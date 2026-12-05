function newNode(tagName, parent) {
    return {
        tagName: tagName,
        childNodes: [],
        parentNode: parent
    };
}

function appendChild(node, tagName) {
    var child = newNode(tagName, node);
    node.childNodes.push(child);
}

var root = newNode("root", null);
for (var i = 0; i < 2; i++) {
    appendChild(root, i === 0 ? "first" : "second");
}

console.log(root.tagName);
console.log(root.childNodes[0].tagName);
console.log(root.childNodes[1].tagName);
