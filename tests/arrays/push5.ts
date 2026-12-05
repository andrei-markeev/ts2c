// The recursive links make this a generic js_var object; numbers starts as number[].
function newNode(parent) {
    return {
        numbers: [10, 20, 30],
        children: [],
        parentNode: parent
    };
}

function appendChild(node) {
    node.children.push(newNode(node));
}

var root = newNode(null);
appendChild(root);

console.log(root.numbers);
console.log(root.numbers[1]);
