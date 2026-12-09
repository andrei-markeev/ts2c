import * as kataw from '@andrei-markeev/kataw';

import { StandardCallHelper } from '../standard';
import { CType, NumberVarType, BooleanVarType, StringVarType, RegexVarType, ArrayType, StructType, DictType, FuncType, PointerVarType, UniversalVarType, VoidType } from './ctypes';
import { TypeMerger } from './merge';
import { TypeResolver } from './resolve';
import { SymbolsHelper } from '../symbols';
import { findParentSourceFile, isCall, isFunctionDeclaration, SyntaxKind_NaNIdentifier } from './utils';
import { astInfo } from '../ast';


export class TypeHelper {

    private arrayLiteralsTypes: { [litArrayPos: number]: CType } = {};
    private typeOfNodeDict: { [id: string]: { type: CType } } = {};
    private typeMerger: TypeMerger = new TypeMerger();
    private typeResolver: TypeResolver;
    public standardCallHelper: StandardCallHelper;

    constructor(private symbolsHelper: SymbolsHelper) {
        this.standardCallHelper = new StandardCallHelper(this);
        this.typeResolver = new TypeResolver(this, symbolsHelper, this.standardCallHelper, this.typeMerger, this.typeOfNodeDict);
    }

    public inferTypes(nodes: kataw.SyntaxNode[]) {
        this.typeResolver.inferTypes(nodes);
    }

    /** Get C type of TypeScript node */
    public getCType(node: kataw.SyntaxNode | null | undefined): CType | null {
        if (!node || !node.kind)
            return null;

        let found = this.typeOfNodeDict[node.id];
        if (found)
            return found.type;

        switch (node.kind) {
            case kataw.SyntaxKind.NumericLiteral:
                return NumberVarType;
            case kataw.SyntaxKind.TrueKeyword:
            case kataw.SyntaxKind.FalseKeyword:
                return BooleanVarType;
            case kataw.SyntaxKind.StringLiteral:
                return StringVarType;
            case kataw.SyntaxKind.RegularExpressionLiteral:
                return RegexVarType;
            case kataw.SyntaxKind.UndefinedKeyword:
            case kataw.SyntaxKind.NullKeyword:
            case SyntaxKind_NaNIdentifier:
                return UniversalVarType;
            case kataw.SyntaxKind.ArrayLiteral:
                {
                    if (!this.arrayLiteralsTypes[node.start])
                        this.determineArrayType(<kataw.ArrayLiteral>node);
                    return this.arrayLiteralsTypes[node.start];
                }
        }

        return null;
    }

    public getCTypeFromTypeNode(typeNode: kataw.TypeAnnotation['type']): CType | undefined {
        switch (typeNode.kind) {
            case kataw.SyntaxKind.NumberKeyword:
            case kataw.SyntaxKind.NumberType:
                return NumberVarType;
            case kataw.SyntaxKind.StringKeyword:
            case kataw.SyntaxKind.StringType:
                return StringVarType;
            case kataw.SyntaxKind.BooleanKeyword:
            case kataw.SyntaxKind.BooleanType:
                return BooleanVarType;
            case kataw.SyntaxKind.UndefinedKeyword:
            case kataw.SyntaxKind.NullKeyword:
                return UniversalVarType;
            case kataw.SyntaxKind.VoidKeyword:
                return VoidType;
            case kataw.SyntaxKind.TypeReference:
                const isExternalType = findParentSourceFile(typeNode).fileName.endsWith('.d.ts');
                const typeName = (typeNode as kataw.TypeReference).typeName.text;
                if (typeName === 'Uint8Array')
                    return new ArrayType('char', 0, false);

                // TODO: here we assume that it's a reference to an object type
                // however, in practice, it can be any type alias
                // in order to solve this, we need to implement type symbols
                const type = new StructType({});
                if (isExternalType) {
                    type.forcedType = "struct " + typeName + " *";
                    type.external = isExternalType;
                }
                return type;
            default:
                console.warn('Type node not supported yet!', kataw.SyntaxKind[typeNode.kind], '=', typeNode.kind)
        }
    }

    /** Get textual representation of type of the parameter for inserting into the C code */
    public getTypeString(cType: CType | null): string {
        if (cType instanceof ArrayType || cType instanceof StructType || cType instanceof DictType || cType instanceof FuncType)
            return cType.getText();
        else if (typeof cType === 'string')
            return cType;
        else
            return "/* Cannot determine variable type from source " + JSON.stringify(cType) + "*/";
    }

    public getDeclaration(n: kataw.Identifier): kataw.Identifier | undefined {
        let s = this.symbolsHelper.getSymbolAtLocation(n);
        return s && s.valueDeclaration;
    }

    public getFunctionDeclarationFromCallArgument(n: kataw.ArgumentListElement): kataw.FunctionDeclaration | null {
        const callNode = n.parent!.parent as kataw.CallExpression;
        const decl = kataw.isIdentifier(callNode.expression) ? this.getDeclaration(callNode.expression) : undefined;
        const parent = decl?.parent;
        return parent && isFunctionDeclaration(parent) ? parent : null;
    }

    private static syntheticNodesCounter = 0;
    public registerSyntheticNode(n: kataw.SyntaxNode | null | undefined, t: CType) {
        if (!n/* || !(n.flags & ts.NodeFlags.Synthesized)*/)
            return false;
        
        n.id = astInfo.nextNodeId++;
        n.end = TypeHelper.syntheticNodesCounter++;
        this.typeResolver.setNodeType(n, t);
    }

    private scopeVariables: { [pos: number]: boolean } = {};
    public registerScopeVariable(decl: kataw.Identifier) {
        this.scopeVariables[decl.start] = true;
    }
    public isScopeVariableDeclaration(decl: kataw.Identifier) {
        return this.scopeVariables[decl.start] || false;
    }
    public isScopeVariable(n: kataw.Identifier) {
        const decl = this.getDeclaration(n);
        return decl && this.scopeVariables[decl.start] || false;
    }

    private determineArrayType(arrLiteral: kataw.ArrayLiteral): ArrayType {
        let elementType: CType = PointerVarType;
        let cap = arrLiteral.elementList.elements.length;
        if (cap > 0)
            elementType = this.getCType(arrLiteral.elementList.elements[0]) || PointerVarType;

        let type = new ArrayType(elementType, cap, false);
        this.arrayLiteralsTypes[arrLiteral.start] = type;
        return type;
    }
}