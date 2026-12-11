export function navigate(path: string) {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  // A new page starts at its top, like a normal link.
  window.scrollTo(0, 0);
}
