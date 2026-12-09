import * as kataw from '@andrei-markeev/kataw';
import { CodeTemplate, CodeTemplateFactory, CTemplateBase } from '../../template';
import { StandardCallResolver, ITypeExtensionResolver } from '../../standard';
import { ArrayType, CType, NumberVarType, PointerVarType } from '../../types/ctypes';
import { IScope } from '../../program';
import { CVariable } from '../../nodes/variable';
import { CExpression } from '../../nodes/expressions';
import { CElementAccess, CSimpleElementAccess } from '../../nodes/elementaccess';
import { TypeHelper } from '../../types/typehelper';
import { isBinaryExpression, isFieldPropertyAccess, isNumericLiteral, isUnaryExpression, isVariableDeclaration } from '../../types/utils';

@StandardCallResolver('slice')
class ArraySliceResolver implements ITypeExtensionResolver {
    public matchesNode(memberType: CType) {
        return memberType instanceof ArrayType;
    }
    public returnType(typeHelper: TypeHelper, call: kataw.CallExpression) {
        let { size, dynamic, elementType } = getSliceParams(typeHelper, call);
        return new ArrayType(elementType, size, dynamic);
    }
    public createTemplate(scope: IScope, node: kataw.CallExpression) {
        return new CArraySlice(scope, node);
    }
    public needsDisposal(typeHelper: TypeHelper, call: kataw.CallExpression) {
        let { dynamic } = getSliceParams(typeHelper, call);
        return call.parent?.kind !== kataw.SyntaxKind.ExpressionStatement && dynamic;
    }
    public getTempVarName(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return "tmp_slice";
    }
    public getEscapeNode(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return null;
    }
}

@CodeTemplate(`
{#statements}
    {#if !topExpressionOfStatement && simpleSlice }
        for ({iteratorVarName} = 0; {iteratorVarName} < {simpleSliceSize}; {iteratorVarName}++)
            {tempVarName}[{iteratorVarName}] = {arrayDataAccess}[{iteratorVarName} + {simpleSliceStart}];
    {#elseif !topExpressionOfStatement && !simpleSlice && !endIndexArg}
        {sizeVarName} = ({startIndexArg}) < 0 ? -({startIndexArg}) : {arraySize} - ({startIndexArg});
        {startVarName} = ({startIndexArg}) < 0 ? {arraySize} + ({startIndexArg}) : ({startIndexArg});
        ARRAY_CREATE({tempVarName}, {sizeVarName}, {sizeVarName});
        for ({iteratorVarName} = 0; {iteratorVarName} < {sizeVarName}; {iteratorVarName}++)
            {tempVarName}->data[{iteratorVarName}] = {arrayDataAccess}[{iteratorVarName} + {startVarName}];
    {#elseif !topExpressionOfStatement && !simpleSlice && endIndexArg}
        {startVarName} = ({startIndexArg}) < 0 ? {arraySize} + ({startIndexArg}) : ({startIndexArg});
        {endVarName} = ({endIndexArg}) < 0 ? {arraySize} + ({endIndexArg}) : ({endIndexArg});
        {sizeVarName} = {endVarName} - {startVarName};
        ARRAY_CREATE({tempVarName}, {sizeVarName}, {sizeVarName});
        for ({iteratorVarName} = 0; {iteratorVarName} < {sizeVarName}; {iteratorVarName}++)
            {tempVarName}->data[{iteratorVarName}] = {arrayDataAccess}[{iteratorVarName} + {startVarName}];
    {/if}
{/statements}
{#if topExpressionOfStatement}
    /* slice doesn't have side effects, skipping */
{#else}
    {tempVarName}
{/if}`)
class CArraySlice extends CTemplateBase {
    public topExpressionOfStatement: boolean;
    public tempVarName: string | null = null;
    public iteratorVarName: string = '';
    public sizeVarName: string = '';
    public startVarName: string = '';
    public endVarName: string = '';
    public arraySize: CSimpleElementAccess | null = null;
    public arrayDataAccess: CArrayDataAccess | null = null;
    public startIndexArg: CExpression = "0";
    public endIndexArg: CExpression | null = null;
    public simpleSlice: boolean = false;
    public simpleSliceSize: number = 0;
    public simpleSliceStart: number = 0;
    constructor(scope: IScope, call: kataw.CallExpression) {
        super();
        this.topExpressionOfStatement = call.parent?.kind === kataw.SyntaxKind.ExpressionStatement;
        if (this.topExpressionOfStatement)
            return;

        let propAccess = <kataw.IndexExpression>call.expression;
        let varType = <ArrayType>scope.root.typeHelper.getCType(propAccess.member);
        let varAccess = new CElementAccess(scope, propAccess.member);
        this.arraySize = new CSimpleElementAccess(scope, varType, varAccess, "length");
        this.arrayDataAccess = new CArrayDataAccess(scope, varAccess, varType.isDynamicArray);

        this.iteratorVarName = scope.root.symbolsHelper.addIterator(propAccess);
        scope.variables.push(new CVariable(scope, this.iteratorVarName, NumberVarType));

        let args = call.argumentList.elements.map(a => CodeTemplateFactory.createForNode(scope, a));
        this.startIndexArg = args[0] || "0";
        this.endIndexArg = args.length == 2 ? args[1] || "0" : null;

        let { start, size, dynamic } = getSliceParams(scope.root.typeHelper, call);
        if (!dynamic) {
            this.simpleSlice = true;
            this.simpleSliceStart = start;
            this.simpleSliceSize = size;
            const reuseVariable = tryReuseExistingVariable(call);
            if (reuseVariable)
                this.tempVarName = reuseVariable.text;
            else {
                this.tempVarName = scope.root.symbolsHelper.addTemp(propAccess, "tmp_slice");
                scope.variables.push(new CVariable(scope, this.tempVarName, new ArrayType(varType.elementType, this.simpleSliceSize, false)));
            }
            return;
        }        
       
        this.tempVarName = scope.root.memoryManager.getReservedTemporaryVarName(call);
        if (this.tempVarName === null)
            throw new Error("Temporary variable was not reserved by memory manager for Array.slice!");
        let arrayType = <ArrayType>scope.root.typeHelper.getCType(propAccess.member);
        let tempVarType = new ArrayType(arrayType.elementType, 0, true);
        if (!scope.root.memoryManager.variableWasReused(call))
            scope.variables.push(new CVariable(scope, this.tempVarName, tempVarType));
        this.sizeVarName = scope.root.symbolsHelper.addTemp(propAccess, this.tempVarName + "_size");
        scope.variables.push(new CVariable(scope, this.sizeVarName, NumberVarType));
        this.startVarName = scope.root.symbolsHelper.addTemp(propAccess, this.tempVarName + "_start");
        scope.variables.push(new CVariable(scope, this.startVarName, NumberVarType));
        if (args.length == 2) {
            this.endVarName = scope.root.symbolsHelper.addTemp(propAccess, this.tempVarName + "_end");
            scope.variables.push(new CVariable(scope, this.endVarName, NumberVarType));
        }
        scope.root.headerFlags.array = true;
    }

}

@CodeTemplate(`
{#if isDynamicArray}
    {elementAccess}->data
{#else}
    {elementAccess}
{/if}`)
class CArrayDataAccess {
    constructor(scope: IScope, public elementAccess: CElementAccess, public isDynamicArray: boolean) {}
}

interface SliceParams {
    start: number;
    size: number;
    dynamic: boolean;
    elementType: CType;
}

function getSliceParams(typeHelper: TypeHelper, call: kataw.CallExpression) {
    let params: SliceParams = { start: 0, size: 0, dynamic: true, elementType: PointerVarType };
    if (!isFieldPropertyAccess(call.expression))
        return params;
    let objType = typeHelper.getCType(call.expression.member);
    if (!(objType instanceof ArrayType))
        return params;
    params.elementType = objType.elementType;
    let reuseVar = tryReuseExistingVariable(call);
    let reuseVarType = reuseVar && typeHelper.getCType(reuseVar);
    let reuseVarIsDynamicArray = !!reuseVar && reuseVarType instanceof ArrayType && reuseVarType.isDynamicArray;
    let argsAsNumbers = call.argumentList.elements.map(getNumber)
    let isSimpleSlice = !reuseVarIsDynamicArray && !objType.isDynamicArray && argsAsNumbers.length > 0 && argsAsNumbers.every(n => n !== null);
    if (isSimpleSlice) {
        let arraySize = objType.capacity;
        let startIndexArg = argsAsNumbers[0]!;
        if (call.argumentList.elements.length == 1) {
            params.start = startIndexArg < 0 ? arraySize + startIndexArg : startIndexArg;
            params.size = startIndexArg < 0 ? -startIndexArg : arraySize - startIndexArg;
        } else {
            let endIndexArg = argsAsNumbers[1]!;
            params.start = startIndexArg < 0 ? arraySize + startIndexArg : startIndexArg;
            params.size = (endIndexArg < 0 ? arraySize + endIndexArg : endIndexArg) - params.start;
        }
        params.dynamic = params.size <= 0; // C standard doesn't allow creating static arrays with zero size, so we have to go with a dynamic array if size is 0
    }
    return params;
}

function getNumber(element: kataw.SyntaxNode) {
    if (isNumericLiteral(element))
        return +element.text;
    else if (isUnaryExpression(element) && element.operandToken.kind === kataw.SyntaxKind.Subtract && isNumericLiteral(element.operand))
        return -element.operand.text;
    else
        return null;
}

function tryReuseExistingVariable(node: kataw.SyntaxNode): kataw.Identifier | null {
    const parent = node.parent;
    if (!parent)
        return null;
    if (isBinaryExpression(parent) && kataw.isIdentifier(parent.left))
        return parent.left;
    if (isVariableDeclaration(parent) && parent.binding && kataw.isIdentifier(parent.binding))
        return parent.binding;
    return null;
}
