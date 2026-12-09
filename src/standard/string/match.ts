import * as kataw from '@andrei-markeev/kataw';
import { CodeTemplate, CodeTemplateFactory, CTemplateBase } from '../../template';
import { StandardCallResolver, ITypeExtensionResolver } from '../../standard';
import { ArrayType, CType, RegexVarType, StringVarType } from '../../types/ctypes';
import { IScope } from '../../program';
import { CVariable } from '../../nodes/variable';
import { CExpression } from '../../nodes/expressions';
import { CElementAccess } from '../../nodes/elementaccess';
import { TypeHelper } from '../../types/typehelper';
import { getNodeText } from '../../types/utils';

@StandardCallResolver('match')
export class StringMatchResolver implements ITypeExtensionResolver {
    name = 'StringMatchResolver';
    public matchesNode(memberType: CType) {
        return memberType === StringVarType;
    }
    public objectType(typeHelper: TypeHelper, call: kataw.CallExpression) {
        return StringVarType;
    }
    public argumentTypes(typeHelper: TypeHelper, call: kataw.CallExpression) {
        return call.argumentList.elements.map((a, i) => i == 0 ? RegexVarType : null);
    }
    public returnType(typeHelper: TypeHelper, call: kataw.CallExpression) {
        return new ArrayType(StringVarType, 1, true);
    }
    public createTemplate(scope: IScope, node: kataw.CallExpression) {
        return new CStringMatch(scope, node);
    }
    public needsDisposal(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return node.parent?.kind !== kataw.SyntaxKind.ExpressionStatement;
    }
    public getTempVarName(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return "match_array";
    }
    public getEscapeNode(typeHelper: TypeHelper, node: kataw.CallExpression) {
        return null;
    }
}

@CodeTemplate(`
{#statements}
    {#if !topExpressionOfStatement}
        {matchArrayVarName} = regex_match({regexVar}, {argAccess});
    {/if}
    {#if !topExpressionOfStatement && gcVarName}
        ARRAY_PUSH({gcVarName}, (void *){matchArrayVarName});
    {/if}
{/statements}
{#if !topExpressionOfStatement}
    {matchArrayVarName}
{/if}`)
class CStringMatch extends CTemplateBase
{
    public topExpressionOfStatement: boolean = false;
    public regexVar: CExpression = '';
    public argAccess: CElementAccess | null = null;
    public matchArrayVarName: string = '';
    public gcVarName: string | null = null;
    constructor(scope: IScope, call: kataw.CallExpression) {
        super();
        scope.root.headerFlags.str_substring = true;
        let propAccess = <kataw.IndexExpression>call.expression;
        this.topExpressionOfStatement = call.parent?.kind === kataw.SyntaxKind.ExpressionStatement;

        if (!this.topExpressionOfStatement) {
            if (call.argumentList.elements.length == 1) {
                this.argAccess = new CElementAccess(scope, propAccess.member);
                this.regexVar = CodeTemplateFactory.createForNode(scope, call.argumentList.elements[0]);
                this.gcVarName = scope.root.memoryManager.getGCVariableForNode(call);
                const matchArrayVarName = scope.root.memoryManager.getReservedTemporaryVarName(call);
                if (matchArrayVarName === null)
                    throw new Error("Temporary variable was not reserved by memory manager for String.match!");
                this.matchArrayVarName = matchArrayVarName;
                if (!scope.root.memoryManager.variableWasReused(call))
                    scope.variables.push(new CVariable(scope, this.matchArrayVarName, new ArrayType(StringVarType, 0, true)));
                scope.root.headerFlags.regex_match = true;
                scope.root.headerFlags.array = true;
                scope.root.headerFlags.gc_iterator = true;
            } else
                console.log("Unsupported number of parameters in " + getNodeText(call) + ". Expected one parameter.");
        }
    }
}
