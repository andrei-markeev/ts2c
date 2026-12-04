import * as kataw from "@andrei-markeev/kataw";
import { IScope } from "../program";
import { CodeTemplate, CodeTemplateFactory, CTemplateBase } from "../template";
import { CExpression } from "./expressions";
import { StandardResolversByPropName } from "../standard";
import { MaybeStandardCall } from "../types/utils";
import { ArrayType, StringVarType, UniversalVarType } from "../types/ctypes";
import { CVariable } from "./variable";
import { CAsUniversalVar } from "./typeconvert";

@CodeTemplate(`
{#statements}
    {#if jsvar}
        {varName} = {jsvar};
    {/if}
    switch ({varName}.type) {
    {#if stringTemplate && tempVarName}
            case JS_VAR_STRING:
                {stringBlockStatements {        }=> {this}}
                {tempVarName} = {stringTemplate};
                break;
    {#elseif stringTemplate && !tempVarName}
            case JS_VAR_STRING:
                {stringBlockStatements {        }=> {this}}
                {stringTemplate};
                break;
    {/if}
    {#if arrayTemplate && tempVarName}
            case JS_VAR_ARRAY:
                {arrayBlockStatements {        }=> {this}}
                {tempVarName} = {arrayTemplate};
                break;
    {#elseif arrayTemplate && !tempVarName}
            case JS_VAR_ARRAY:
                {arrayBlockStatements {        }=> {this}}
                {arrayTemplate};
                break;
    {/if}
        case JS_VAR_NULL:
            ARRAY_PUSH(err_defs, "TypeError: Cannot read properties of null (reading '{propName}')");
            THROW(err_defs->size);
            break;
        case JS_VAR_UNDEFINED:
            ARRAY_PUSH(err_defs, "TypeError: Cannot read properties of undefined (reading '{propName}')");
            THROW(err_defs->size);
            break;
        default:
            ARRAY_PUSH(err_defs, "TypeError: {varName}.{propName} is not a function.");
            THROW(err_defs->size);
            break;
    }
{/statements}
{#if !topExpressionOfStatement}
    {tempVarName}
{/if}`)
export class CJsVarStandardCall extends CTemplateBase {
    jsvar: CExpression = '';
    varName: string = '';
    arrayBlockStatements: CExpression[] = [];
    arrayTemplate: CExpression = '';
    stringBlockStatements: CExpression[] = [];
    stringTemplate: CExpression = '';
    propName: string = '';
    topExpressionOfStatement: boolean = false;
    tempVarName: string = '';
    constructor(scope: IScope, call: MaybeStandardCall)
    {
        super();

        this.topExpressionOfStatement = call.parent.kind === kataw.SyntaxKind.ExpressionStatement;
        const returnType = scope.root.typeHelper.getCType(call);
        if (!this.topExpressionOfStatement) {
            const reservedVarName = scope.root.memoryManager.getReservedTemporaryVarName(call);
            this.tempVarName = reservedVarName || scope.root.symbolsHelper.addTemp(call, 'tmp');
            if (!scope.variables.some(v => v.name === this.tempVarName))
                scope.variables.push(new CVariable(scope, this.tempVarName, returnType));
        }

        if (!kataw.isIdentifier(call.expression.member)) {
            this.jsvar = CodeTemplateFactory.createForNode(scope, call.expression.member);
            this.varName = scope.root.symbolsHelper.addTemp(call, 'tempJsVar');
            scope.variables.push(new CVariable(scope, this.varName, UniversalVarType));
        } else {
            this.varName = call.expression.member.text;
        }
        this.propName = call.expression.expression.text;
        const matchingResolvers = StandardResolversByPropName[this.propName];
        for (const resolver of matchingResolvers) {
            const objType = resolver.objectType(scope.root.typeHelper, call);
            if (objType === StringVarType) {
                const tempScope = { statements: [], variables: scope.variables, root: scope.root, func: scope.func, parent: scope.parent };
                const template = resolver.createTemplate(tempScope, call);
                this.stringTemplate = !this.topExpressionOfStatement && this.propName === 'concat' && returnType === UniversalVarType
                    ? new CAsUniversalVar(tempScope, template, StringVarType)
                    : template;
                for (let statement of tempScope.statements)
                    this.stringBlockStatements.push(statement);
            } else if (objType instanceof ArrayType) {
                const tempScope = { statements: [], variables: scope.variables, root: scope.root, func: scope.func, parent: scope.parent };
                const template = resolver.createTemplate(tempScope, call);
                this.arrayTemplate = !this.topExpressionOfStatement && this.propName === 'concat' && returnType === UniversalVarType
                    ? new CAsUniversalVar(tempScope, template, objType)
                    : template;
                for (let statement of tempScope.statements)
                    this.arrayBlockStatements.push(statement);
            }
        }
        scope.root.headerFlags.try_catch = true;
    }

}
