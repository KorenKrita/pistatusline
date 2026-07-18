/**
 * True for a single typed character sequence; false for control keys and
 * escape sequences. pi delivers raw input as a string, so this is the port's
 * equivalent of ccstatusline's `shouldInsertInput(input, key)` guard: it lets
 * the search/hex/ansi256 accumulators ignore arrow keys, Enter, Backspace and
 * other control input while still capturing printable characters.
 */
export function isPrintable(data: string): boolean {
    if (data.length === 0) {
        return false;
    }
    for (const ch of data) {
        const code = ch.codePointAt(0);
        if (code === undefined || code < 0x20 || code === 0x7f) {
            return false;
        }
    }
    return true;
}
