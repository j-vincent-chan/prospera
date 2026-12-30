/** Whether something typed on this page is not saved yet. The editors say so; the tabs ask before they lead away. Browser only. */
let held = 0;

/** Says there is unsaved text, until the returned function is called. */
export function holdUnsaved(): () => void {
  held += 1;
  let mine = true;
  return () => {
    if (mine) held -= 1;
    mine = false;
  };
}

export const hasUnsaved = (): boolean => held > 0;
