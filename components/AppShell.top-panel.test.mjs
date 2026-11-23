import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("./AppShell.tsx", import.meta.url), "utf8");

// The effect that dismisses a top dropdown on a press elsewhere, run as it is.
function effectSource() {
  const start = source.indexOf("  // The top dropdowns (Agents");
  const end = source.indexOf("  }, [activeTopPanel]);", start);
  assert.notEqual(start, -1, "the top-panel dismissal effect is missing");
  assert.notEqual(end, -1, "the top-panel dismissal effect must still depend on activeTopPanel");
  return source.slice(start, end + "  }, [activeTopPanel]);".length);
}

function runEffect(activeTopPanel) {
  const listeners = [];
  const state = { closed: 0, cleanups: 0 };
  const topBar = { name: "top-bar" };
  const chat = { name: "chat" };
  const context = vm.createContext({
    activeTopPanel,
    topBarRef: { current: topBar },
    setActiveTopPanel: (next) => {
      assert.equal(next, null);
      state.closed += 1;
    },
    useEffect: (effect) => {
      const cleanup = effect();
      listeners.push(cleanup);
      if (cleanup) state.cleanups += 1;
    },    document: {
      addEventListener: (type, handler, capture) => {
        assert.equal(type, "pointerdown");
        assert.equal(capture, true, "the press must be seen before the page reacts to it");
        state.handler = handler;
      },
      removeEventListener: (type, handler) => {
        assert.equal(type, "pointerdown");
        state.removedHandler = handler;
      },
    },
    // Every event's path starts outside the bar; the tests decide what it holds.
    press: (path) => state.handler?.({ composedPath: () => path }),
  });
  new vm.Script(stripTypeScriptTypes(effectSource())).runInContext(context);
  return { state, topBar, chat, context, listeners };
}

test("a press outside the top bar closes the open dropdown", () => {
  const { state, topBar, context } = runEffect("agents");
  context.press([context.press, { name: "chat" }]);
  assert.equal(state.closed, 1);
  // A press inside the bar (its buttons, and the panel it holds) leaves it be.
  context.press([{ name: "agents-button" }, topBar]);
  context.press([topBar]);
  assert.equal(state.closed, 1, "clicks in the bar or its panel must not dismiss it");
});

test("no press listener is installed without a dropdown, or for the Debug panel", () => {
  for (const panel of [null, "debug"]) {
    const { state } = runEffect(panel);
    assert.equal(state.handler, undefined, `${panel} must not register a dismissal`);
  }
});

test("the listener is removed when the panel closes", () => {
  const { state, listeners } = runEffect("system");
  assert.equal(state.cleanups, 1);
  // React runs the cleanup on unmount and before the next effect run.
  listeners[0]();
  assert.equal(state.removedHandler, state.handler);
});
