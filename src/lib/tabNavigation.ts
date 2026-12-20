import type { NavigateFunction } from "react-router-dom";
import { TabBackMachine, type NavKind, type TabBackAction } from "@/lib/tabBack";

/**
 * Session-wide tab-shell navigation controller (see
 * lib/tabBack.ts for the model). Layout registers the router
 * navigate function and feeds popstate/location events in;
 * tab bars, the sidebar, the avatar and the logo call
 * requestTabSwitch instead of navigating directly, so tab
 * taps collapse history instead of stacking it.
 */

const machine = new TabBackMachine();
let navigateFn: NavigateFunction | null = null;

function execute(actions: TabBackAction[]): void {
  for (const action of actions) {
    switch (action.type) {
      case "navigate":
        navigateFn?.(action.to, { replace: true });
        break;
      case "pushGuard":
        window.history.pushState({ rcGuard: action.root }, "", action.url);
        machine.noteGuardPushed(action.root);
        break;
      case "back":
        window.history.back();
        break;
      case "go":
        window.history.go(action.delta);
        break;
    }
  }
}

export function registerTabNavigator(navigate: NavigateFunction): void {
  navigateFn = navigate;
}

/** Tab tap from the bottom bar, sidebar, avatar or logo. */
export function requestTabSwitch(target: string): void {
  execute(machine.tabTap(target));
}

/** Popstate landing from Layout's listener. */
export function handleTabPopState(event: PopStateEvent): void {
  execute(machine.onPop(event.state, window.location.pathname, window.location.search));
}

/** Router location change from Layout's effect. */
export function handleTabLocation(
  pathname: string,
  search: string,
  state: unknown,
  navKind: NavKind,
): void {
  execute(machine.onLocation(pathname, search, state, navKind));
}
