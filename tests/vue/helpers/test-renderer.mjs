import { createRenderer } from 'vue';

const defaultCreateElement = (tag) => ({
  tag,
  children: [],
  props: {},
  listeners: new Map(),
});

/**
 * Create a minimal Vue renderer for component tests. Callers can override any
 * renderer hook; the shared defaults keep the test files free of boilerplate.
 */
export function createTestRenderer(overrides = {}) {
  return createRenderer({
    createElement: defaultCreateElement,
    createText: (text) => ({ text }),
    createComment: (text) => ({ text }),
    setText: (node, text) => { node.text = text; },
    setElementText: (node, text) => { node.text = text; },
    patchProp: (node, key, _old, value) => { node.props[key] = value; },
    insert: (node, parent) => { (parent.children ||= []).push(node); node.parent = parent; },
    remove: (node) => {
      const index = node.parent?.children?.indexOf(node) ?? -1;
      if (index >= 0) node.parent.children.splice(index, 1);
    },
    parentNode: (node) => node.parent,
    nextSibling: () => null,
    ...overrides,
  });
}
