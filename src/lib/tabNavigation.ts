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
        navigateFn?.(action.to, { replace: action.replace });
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

/**
 * True when the browser should handle the click itself: ctrl/cmd
 * click, shift click, alt click and middle click open a new tab
 * or window. Tab links must not preventDefault those.
 */
export function isModifiedClick(event: {
  button?: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}): boolean {
  return Boolean(
    (event.button !== undefined && event.button !== 0) ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey,
  );
}

/** onClick for tab links: plain click switches tab, modified click is the browser's. */
export function tabLinkClick(
  event: {
    button?: number;
    metaKey?: boolean;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    preventDefault: () => void;
  },
  target: string,
): void {
  if (isModifiedClick(event)) return;
  event.preventDefault();
  requestTabSwitch(target);
}

/**
 * Fresh shell state after sign-in. SignIn calls this before
 * landing on Feed so history remnants from before sign-in
 * (an old Profile root and its guard) can never resurface
 * on back. The flag is consumed by the next location
 * change, which is the Feed landing itself.
 */
let authLandingPending = false;

export function noteAuthLanding(): void {
  authLandingPending = true;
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
  if (authLandingPending) {
    authLandingPending = false;
    machine.reset();
  }
  execute(machine.onLocation(pathname, search, state, navKind));
}
