import * as kataw from '@andrei-markeev/kataw';
import { CodeTemplate, CodeTemplateFactory, CTemplateBase } from '../../template';
import { StandardCallResolver, ITypeExtensionResolver } from '../../standard';
import { StringVarType, CType, UniversalVarType } from '../../types/ctypes';
import { IScope } from '../../program';
import { CVariable } from '../../nodes/variable';
import { CExpression } from '../../nodes/expressions';
import { CAsString } from '../../nodes/typeconvert';
import { TypeHelper } from '../../types/typehelper';

@StandardCallResolver('concat')
class StringConcatResolver implements ITypeExtensionResolver {
    public matchesNode(memberType: CType) {
        return memberType === StringVarType;
    }
    public objectType(typeHelper: TypeHelper, call: kataw.CallExpression) {
        return StringVarType;
    }
    public returnType(typeHelper: TypeHelper, call: kataw.CallExpression) {
        return StringVarType;
    }
    public createTemplate(scope: IScope, node: kataw.CallExpression) {
        return new CStringConcat(scope, node);
    }
    public needsDisposal(typeHelper: TypeHelper, node: kataw.CallExpression) {
        // if parent is expression statement, then this is the top expression
        // and thus return value is not used, so the temporary variable will not be created
        return node.parent?.kind !== kataw.SyntaxKind.ExpressionStatement;
    }
    public getTempVarName(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return "concatenated_str";
    }
    public getEscapeNode(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return null;
    }
}

@CodeTemplate(`
{#statements}
    {#if !topExpressionOfStatement}
        {tempVarName} = malloc({sizes{+}=>{this}} + 1);
        assert({tempVarName} != NULL);
        ((char *){tempVarName})[0] = '\\0';
        {concatValues}
    {/if}
{/statements}
{#if !topExpressionOfStatement}
    {tempVarName}
{/if}`)
class CStringConcat extends CTemplateBase {
    public topExpressionOfStatement: boolean;
    public tempVarName: string = '';
    public indexVarName: string = '';
    public concatValues: CConcatValue[] = [];
    public sizes: CGetSize[] = [];
    constructor(scope: IScope, call: kataw.CallExpression) {
        super();

        const propAccess = <kataw.IndexExpression>call.expression;
        const isUniversalReceiver = scope.root.typeHelper.getCType(propAccess.member) === UniversalVarType;
        this.topExpressionOfStatement = call.parent?.kind === kataw.SyntaxKind.ExpressionStatement;

        if (!this.topExpressionOfStatement) {
            if (isUniversalReceiver) {
                this.tempVarName = scope.root.symbolsHelper.addTemp(call, 'concat_string');
                scope.variables.push(new CVariable(scope, this.tempVarName, "char *", { initializer: "NULL" }));
            } else {
                const tempVarName = scope.root.memoryManager.getReservedTemporaryVarName(call);
                if (tempVarName === null)
                    throw new Error("Temporary variable was not reserved by memory manager for String.concat!");
                this.tempVarName = tempVarName;
                if (!scope.root.memoryManager.variableWasReused(call))
                    scope.variables.push(new CVariable(scope, this.tempVarName, "char *"));
            }
            const receiver = isUniversalReceiver
                ? "((const char *)" + CodeTemplateFactory.templateToString(CodeTemplateFactory.createForNode(scope, propAccess.member)) + ".data)"
                : new CAsString(scope, propAccess.member, false);
            const toConcatenate = [{
                value: receiver,
                conversion: receiver instanceof CAsString ? receiver : null
            }].concat(call.argumentList.elements.map(node => {
                const conversion = new CAsString(scope, node, false);
                return { value: conversion, conversion };
            }));
            this.sizes = toConcatenate.map(a => new CGetSize(a.value));
            this.concatValues = toConcatenate.map(a => new CConcatValue(scope, this.tempVarName, a.value, a.conversion));
        }
        scope.root.headerFlags.strings = true;
        scope.root.headerFlags.malloc = true;
        scope.root.headerFlags.str_int16_t_cat = true;
    }

}

@CodeTemplate(`strlen({value})`)
class CGetSize {
    constructor(public value: CExpression) { }
}

@CodeTemplate(`
strcat((char *){tempVarName}, {value});
{#if freeIfNeeded}
    if ({needDisposeVarName})
        free((void *){value});
{#elseif freeAfterUse}
    free((void *){value});
{/if}
`)
class CConcatValue {
    public freeIfNeeded: boolean;
    public freeAfterUse: boolean;
    public needDisposeVarName: string;
    constructor(scope: IScope, public tempVarName: string, public value: CExpression, conversion: CAsString | null = null) {
        this.freeIfNeeded = conversion !== null && conversion.isUniversalVar && !conversion.gcVarName;
        this.freeAfterUse = conversion !== null && (conversion.isNumber || conversion.isArray) && !conversion.gcVarName;
        this.needDisposeVarName = conversion ? conversion.needDisposeVarName : "";
    }
}
