/** localStorage can throw (private mode, blocked cookies), so every use goes through here. */
export function readStorage(key: string): string | null {
  try {
    return globalThis.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    globalThis.localStorage.setItem(key, value);
  } catch {
    // The choice just isn't remembered.
  }
}

export function removeStorage(key: string): void {
  try {
    globalThis.localStorage.removeItem(key);
  } catch {
    // nothing to remove
  }
}

/** Same, for values that only matter while this tab is open. */
export function readSession(key: string): string | null {
  try {
    return globalThis.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string): void {
  try {
    globalThis.sessionStorage.setItem(key, value);
  } catch {
    // The value just isn't remembered.
  }
}
