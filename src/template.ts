import { IScope } from './program';
import { getNodeText } from './types/utils';

interface INode { kind: number; };

export class CTemplateBase {
    new(scope: IScope, node: INode) { };
    resolve(): string { return "" }
}

export class CStatementList<T = any> extends Array<T> { }

type CTemplateBaseConstructor = CTemplateBase["new"];

var nodeKindTemplates: { [kind: string]: CTemplateBaseConstructor } = {};

export class CodeTemplateFactory {
    public static createForNode(scope: IScope, node: INode): string | CTemplateBase {
        return nodeKindTemplates[node.kind] ? new nodeKindTemplates[node.kind](scope, node)
            : "/* Unsupported node: " + getNodeText(node as any).replace(/[\n\s]+/g, ' ') + " */;\n";
    }
    public static templateToString(template: string | CTemplateBase) {
        return typeof(template) === "string" ? template : template.resolve();
    }
}

export function CodeTemplate(tempString: string, nodeKind?: number | number[]): ClassDecorator {
    return function (target: CTemplateBaseConstructor) {
        const newConstructor = function (scope: IScope, node: INode) {
            let retValue = Reflect.construct(target, arguments);
            let [code, statements] = processTemplate(tempString, retValue);
            if (statements)
                scope.statements.push(statements);
            retValue.resolve = function () {
                return code;
            };
            return retValue;
        };

        if (nodeKind) {
            if (typeof nodeKind === 'number')
                nodeKindTemplates[nodeKind] = newConstructor;
            else
                for (let nk of nodeKind)
                    nodeKindTemplates[nk] = newConstructor;
        }

        return newConstructor;

    } as ClassDecorator;
}

/** Returns: [code, statements] */
function processTemplate(template: string, args: string | CTemplateBase): [string, string] {

    let statements = "";
    if (template.indexOf("{#statements}") > -1) {
        let statementsStartPos = template.indexOf("{#statements}");
        let statementsBodyStartPos = statementsStartPos + "{#statements}".length;
        let statementsBodyEndPos = template.indexOf("{/statements}");
        let statementsEndPos = statementsBodyEndPos + "{/statements}".length;
        while (statementsStartPos > 0 && (template[statementsStartPos - 1] == ' ' || template[statementsStartPos - 1] == '\n'))
            statementsStartPos--;
        if (statementsBodyEndPos > 0 && template[statementsBodyEndPos - 1] == '\n')
            statementsBodyEndPos--;
        let templateText = template.slice(statementsBodyStartPos, statementsBodyEndPos).replace(/\n    /g, '\n');
        let [c, s] = processTemplate(templateText, args);
        statements += s + c;
        template = template.slice(0, statementsStartPos) + template.slice(statementsEndPos);
    }

    if (typeof args === "string")
        return [template.replace(/{this}/g, () => args), statements];

    let ifPos;
    while ((ifPos = template.indexOf("{#if ")) > -1) {
        let posBeforeIf = ifPos;
        while (posBeforeIf > 0 && template[posBeforeIf - 1] == ' ')
            posBeforeIf--;
        ifPos += 5;
        let conditionStartPos = ifPos;
        while (template[ifPos] != "}")
            ifPos++;

        let endIfPos = template.indexOf("{/if}", ifPos);
        let elseIfPos = template.indexOf("{#elseif ", ifPos);
        let elsePos = template.indexOf("{#else}", ifPos);

        if (elseIfPos !== -1 && elseIfPos > endIfPos)
            elseIfPos = -1;
        if (elsePos !== -1 && elsePos > endIfPos)
            elsePos = -1;

        let endIfBodyPos = endIfPos;
        if (elseIfPos != -1 && elseIfPos < endIfBodyPos)
            endIfBodyPos = elseIfPos;
        if (elsePos != -1 && elsePos < endIfBodyPos)
            endIfBodyPos = elsePos;
        if (endIfBodyPos > 0 && template[endIfBodyPos - 1] == '\n')
            endIfBodyPos--;

        let posAfterIf = endIfPos + 5;
        if (endIfPos > 0 && template[endIfPos - 1] == '\n')
            endIfPos--;

        let evalText = template.slice(conditionStartPos, ifPos);
        for (let k in args)
            evalText = evalText.replace(new RegExp("\\b" + k + "\\b", "g"), function (m) { return "args." + m; });
        let evalResult: boolean = new Function('args', 'return ' + evalText)(args);
        if (evalResult)
            template = template.slice(0, posBeforeIf) + template.slice(ifPos + 1, endIfBodyPos).replace(/\n    /g, '\n').replace(/^\n+/, '') + template.slice(posAfterIf);
        else if (elseIfPos > -1)
            template = template.slice(0, posBeforeIf) + "{#" + template.slice(elseIfPos + 6);
        else if (elsePos > -1)
            template = template.slice(0, posBeforeIf) + template.slice(elsePos + 7, endIfPos).replace(/\n    /g, '\n').replace(/^\n+/, '') + template.slice(posAfterIf);
        else
            template = template.slice(0, posBeforeIf) + template.slice(posAfterIf);

    }

    let replaced = false;
    for (var k in args) {
        if (k == "resolve")
            continue;
        if (args[k] && args[k].push) {
            let data = { template };
            while (replaceArray(data, k, args[k], statements))
                replaced = true;
            template = data.template;
        }
        else {
            let index = -1;
            while ((index = template.indexOf("{" + k + "}")) > -1) {
                let spaces = '';
                while (template.length > index && template[index-1] == ' ') {
                    index--;
                    spaces+=' ';
                }
                let value = args[k];
                if (value && value.resolve)
                    value = value.resolve();
                if (value && typeof value === 'string')
                    value = value.replace(/\n/g, '\n'+spaces);
                template = template.replace("{" + k + "}", () => value);
                replaced = true;
            }
        }
    }
    if (args["resolve"] && !replaced && template.indexOf("{this}") > -1) {
        template = template.replace("{this}", () => args["resolve"]());
    }
    template = template.replace(/^[\n]*/, '').replace(/\n\s*[\n\s]*\n/g, '\n\n').replace(/\{\n\s*\n/g, '{\n').replace(/\n\s*\n(\s*)\}/g, '\n$1}');
    return [template, statements];
}

function replaceArray(data, k, array, statements) {
    let pos = data.template.indexOf("{" + k + '}');
    if (pos != -1) {
        let elementsResolved = '';
        for (let element of array) {
            let [resolvedElement, elementStatements] = processTemplate("{this}", element);
            statements += elementStatements;
            elementsResolved += resolvedElement;
        }

        data.template = data.template.slice(0, pos) + elementsResolved + data.template.slice(pos + k.length + 2);
        return true;
    }
    if (pos == -1)
        pos = data.template.indexOf("{" + k + ' ');
    if (pos == -1)
        pos = data.template.indexOf("{" + k + '=');
    if (pos == -1)
        pos = data.template.indexOf("{" + k + '{');
    if (pos == -1)
        return false;
    let startPos = pos;
    pos += k.length + 1;
    while (data.template[pos] == ' ')
        pos++;
    let separator = '';

    if (data.template[pos] == '{') {
        pos++;
        while (data.template[pos] != '}' && pos < data.template.length) {
            separator += data.template[pos]
            pos++;
        }
        pos++;
    }
    if (pos >= data.template.length - 2 || data.template[pos] !== "=" || data.template[pos + 1] !== ">")
        throw new Error("Internal error: incorrect template format for array " + k + ".");

    pos += 2;
    if (data.template[pos] == ' ' && data.template[pos + 1] != ' ')
        pos++;

    let curlyBracketCounter = 1;
    let elementTemplateStart = pos;
    while (curlyBracketCounter > 0) {
        if (pos == data.template.length)
            throw new Error("Internal error: incorrect template format for array " + k + ".");
        if (data.template[pos] == '{')
            curlyBracketCounter++;
        if (data.template[pos] == '}')
            curlyBracketCounter--;
        pos++;
    }
    let elementTemplate = data.template.slice(elementTemplateStart, pos - 1);
    let elementsResolved = "";

    for (let element of array) {
        let [resolvedElement, elementStatements] = processTemplate(elementTemplate, element);
        statements += elementStatements;

        if (array instanceof CStatementList) {
            resolvedElement = resolvedElement.replace(/[;\n]+;([\s\r\n])/g, ';$1');
            if (resolvedElement.search(/\n/) > -1) {
                for (let line of resolvedElement.split('\n')) {
                    if (line != '') {
                        if (elementsResolved != "")
                            elementsResolved += separator;
                        elementsResolved += line + '\n';
                    }
                }
            }
            else {
                if (elementsResolved != "" && resolvedElement != "")
                    elementsResolved += separator;
                if (resolvedElement.search(/^[\n\s]*$/) == -1)
                    elementsResolved += resolvedElement + '\n';
            }
        }
        else {
            if (elementsResolved != "")
                elementsResolved += separator;
            elementsResolved += resolvedElement;
        } 

    }

    if (array.length == 0) {
        while (pos < data.template.length && data.template[pos] == ' ')
            pos++;
        if (pos < data.template.length && data.template[pos] == '\n')
            pos++;
        while (startPos > 0 && data.template[startPos - 1] == ' ')
            startPos--;
        if (startPos > 0 && data.template[startPos - 1] == '\n')
            startPos--;
        if (data.template[startPos] == '\n')
            startPos++;
    }
    data.template = data.template.slice(0, startPos) + elementsResolved.replace(/[\n\s]+$/,'') + data.template.slice(pos);
    return true;
}