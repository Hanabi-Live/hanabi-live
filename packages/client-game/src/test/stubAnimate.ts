/**
 * Gives every element an `animate` method for a test, since the "jsdom" library has no animations.
 * An animation here only sends its events: it finishes at once, and `cancel` sends its "cancel"
 * event. Returns the animations that start, in order.
 */
export function stubAnimate(): readonly Animation[] {
  const animations: Animation[] = [];
  Element.prototype.animate = function animate() {
    const animation = new EventTarget() as Animation;
    Object.assign(animation, {
      finished: Promise.resolve(animation),
      cancel: () => {
        animation.dispatchEvent(new Event("cancel"));
      },
    });
    animations.push(animation);
    return animation;
  };
  return animations;
}
