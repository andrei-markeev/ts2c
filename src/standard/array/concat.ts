import * as kataw from '@andrei-markeev/kataw';
import { CodeTemplate, CodeTemplateFactory, CTemplateBase } from '../../template';
import { StandardCallResolver, ITypeExtensionResolver } from '../../standard';
import { ArrayType, CType, NumberVarType, PointerVarType, UniversalVarType } from '../../types/ctypes';
import { IScope } from '../../program';
import { CVariable, jsVarPayloadDisposer } from '../../nodes/variable';
import { CExpression } from '../../nodes/expressions';
import { CArrayAccess, CSimpleElementAccess } from '../../nodes/elementaccess';
import { CAsUniversalVar } from '../../nodes/typeconvert';
import { TypeHelper } from '../../types/typehelper';
import { MaybeStandardCall } from '../../types/utils';

@StandardCallResolver('concat')
class ArrayConcatResolver implements ITypeExtensionResolver {
    public matchesNode(memberType: CType) {
        return memberType === UniversalVarType || memberType instanceof ArrayType;
    }
    public objectType(typeHelper: TypeHelper, call: MaybeStandardCall): CType {
        return new ArrayType(PointerVarType, 0, false);
    }
    public returnType(typeHelper: TypeHelper, call: kataw.CallExpression) {
        let propAccess = <kataw.IndexExpression>call.expression;
        let type = typeHelper.getCType(propAccess.member);
        return type instanceof ArrayType ? new ArrayType(type.elementType, 0, true)
            : UniversalVarType;
    }
    public getResultDisposal(typeHelper: TypeHelper, call: MaybeStandardCall) {
        return typeHelper.getCType(call) === UniversalVarType ? jsVarPayloadDisposer : null;
    }
    public createTemplate(scope: IScope, node: kataw.CallExpression) {
        return new CArrayConcat(scope, node);
    }
    public needsDisposal(typeHelper: TypeHelper, node: kataw.CallExpression) {
        // if parent is expression statement, then this is the top expression
        // and thus return value is not used, so the temporary variable will not be created
        return node.parent?.kind !== kataw.SyntaxKind.ExpressionStatement;
    }
    public getTempVarName(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return "tmp_array";
    }
    public getEscapeNode(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return node;
    }
}

@CodeTemplate(`
{#statements}
    {#if !topExpressionOfStatement}
        ARRAY_CREATE({tempVarName}, {sizes{+}=>{this}}, 0);
        {tempVarName}->size = {tempVarName}->capacity;
        {indexVarName} = 0;
        {concatValues}
    {/if}
{/statements}
{#if !topExpressionOfStatement}
    {tempVarName}
{/if}`)
class CArrayConcat extends CTemplateBase {
    public topExpressionOfStatement: boolean;
    public tempVarName: string | null = null;
    public indexVarName: string = '';
    public arrayAccess: CArrayAccess | null = null;
    public isUniversalReceiver: boolean = false;
    public concatValues: CConcatValue[] = [];
    public sizes: CGetSize[] = [];
    constructor(scope: IScope, call: kataw.CallExpression) {
        super();
        let propAccess = <kataw.IndexExpression>call.expression;
        this.arrayAccess = new CArrayAccess(scope, propAccess.member);
        const type = scope.root.typeHelper.getCType(propAccess.member);
        this.isUniversalReceiver = type === UniversalVarType;
        this.topExpressionOfStatement = call.parent?.kind === kataw.SyntaxKind.ExpressionStatement;

        if (!this.topExpressionOfStatement) {
            const elementType = type instanceof ArrayType ? type.elementType : UniversalVarType;
            if (this.isUniversalReceiver) {
                this.tempVarName = scope.root.symbolsHelper.addTemp(call, 'concat_array');
                scope.variables.push(new CVariable(scope, this.tempVarName, new ArrayType(elementType, 0, true), { initializer: 'NULL' }));
            } else {
                this.tempVarName = scope.root.memoryManager.getReservedTemporaryVarName(call);
                if (this.tempVarName === null)
                    throw new Error("Temporary variable was not reserved by memory manager for Array.concat!");

                if (!scope.root.memoryManager.variableWasReused(call))
                    scope.variables.push(new CVariable(scope, this.tempVarName, new ArrayType(elementType, 0, true)));
            }
            this.indexVarName = scope.root.symbolsHelper.addIterator(call);
            scope.variables.push(new CVariable(scope, this.indexVarName, NumberVarType));
            let args = call.argumentList.elements.map(a => ({ node: a, template: CodeTemplateFactory.createForNode(scope, a) }));
            let toConcatenate = [{node: propAccess.member, template: this.arrayAccess as CExpression}].concat(args);
            this.sizes = toConcatenate.map(a => new CGetSize(scope, a.node, a.template, this.isUniversalReceiver && a.node === propAccess.member));
            this.concatValues = toConcatenate.map(a => new CConcatValue(
                scope,
                this.tempVarName!,
                elementType,
                a.node,
                a.template,
                this.indexVarName,
                this.isUniversalReceiver && a.node === propAccess.member
            ));
        }
        scope.root.headerFlags.array = true;
    }

}

@CodeTemplate(`
{#if staticArraySize}
    {staticArraySize}
{#elseif isArray}
    {value}->size
{#else}
    1
{/if}`)
class CGetSize {
    public staticArraySize: number;
    public isArray: boolean;
    constructor(scope: IScope, valueNode: kataw.ExpressionNode, public value: CExpression, isUniversalArray: boolean = false) {
        let type = scope.root.typeHelper.getCType(valueNode);
        this.isArray = isUniversalArray || type instanceof ArrayType;
        this.staticArraySize = type instanceof ArrayType && !type.isDynamicArray ? type.capacity : 0;
    }
}

@CodeTemplate(`
{#if staticArraySize}
    for ({iteratorVarName} = 0; {iteratorVarName} < {staticArraySize}; {iteratorVarName}++)
        {arrayAccess}->data[{indexVarName}++] = {arrayElement};
{#elseif isArray}
    for ({iteratorVarName} = 0; {iteratorVarName} < {value}->size; {iteratorVarName}++)
        {arrayAccess}->data[{indexVarName}++] = {arrayElement};
{#else}
    {arrayAccess}->data[{indexVarName}++] = {scalarValue};
{/if}
`)
class CConcatValue {
    public staticArraySize: number;
    public isArray: boolean;
    public iteratorVarName: string = '';
    public arrayElement: CExpression = '';
    public scalarValue: CExpression = '';
    constructor(
        scope: IScope,
        public arrayAccess: string,
        destinationElementType: CType,
        valueNode: kataw.ExpressionNode,
        public value: CExpression,
        public indexVarName: string,
        isUniversalArray: boolean = false
    ) {
        const type = scope.root.typeHelper.getCType(valueNode);
        const arrayType = isUniversalArray ? new ArrayType(UniversalVarType, 0, true) : type instanceof ArrayType ? type : null;
        this.isArray = arrayType !== null;
        this.staticArraySize = arrayType && !arrayType.isDynamicArray ? arrayType.capacity : 0;
        if (arrayType) {
            this.iteratorVarName = scope.root.symbolsHelper.addIterator(valueNode);
            scope.variables.push(new CVariable(scope, this.iteratorVarName, NumberVarType));
            const element = new CSimpleElementAccess(scope, arrayType, value, this.iteratorVarName);
            this.arrayElement = destinationElementType === UniversalVarType && arrayType.elementType !== UniversalVarType
                ? new CAsUniversalVar(scope, element, arrayType.elementType)
                : element;
        } else {
            this.scalarValue = destinationElementType === UniversalVarType && type !== null && type !== UniversalVarType
                ? new CAsUniversalVar(scope, value, type)
                : value;
        }
    }
}
