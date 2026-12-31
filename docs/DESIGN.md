# Design principles

For anything people see. How it is built and which part is for what is in `sections/ui.md`. Where a screen the owner passed and a line here disagree, the screen wins.

## The bar

Zillow and Redfin, exactly: layout, controls, shadows, motion and flow. The guide is their site of today, measured last in December 2026; where the two differ or say nothing, Baymard's research on search pages decides (map and list side by side, filters in one row above them, counts beside the choices). Before building a screen, open the same screen there and match its proportions and behavior. The brand, pictures and words stay ours.

## How it looks

- The colors are those of LiberDoor's logo and www.liberdoor.com, which its CEO asked for in December 2026. Deep green, `#103d29`, fills whatever holds white words, numbers or icons (12:1): main buttons, map pins, counts, ticks, the shield of what was checked. Leaf green, `#5bb43f`, is the doors of the logo and otherwise a line, a bar or a dot, never behind words. Bright green, `#91e66a`, takes its place on something dark, and fills the pin that is pointed at. Ink, `#111116`, draws the rest: text, icons, and the thin line around what is chosen. Green is never the color of running text: the owner rejected that ("it looks cheap"). Until then the site had one lighter green, `#78c457`, for all of it.
- The logo is the drawn name, in `apps/web/lib/brand.ts`. It is never typed in Inter beside a mark.
- White cards with a soft shadow lie on a light gray ground, under a white bar with the navigation. A detail page is a column of such cards with a card for the next step beside it.
- Type is Inter, 16/24. Prices and titles are heavy (700 to 800), everything around them is quiet. The exact values are in `apps/web/app/styles/tokens.css`.
- Pictures are real photographs of high quality. Clip art, flat illustrations and drawings made in CSS were rejected.
- Photos belong to a seller's property. A picture that is not that exact home says "Sample photo". A buyer's card has, where a home has its photo, a real aerial picture of the places they want, with those places in leaf green and a white edge.
- Messages feel like iMessage or WhatsApp: the list beside the chat, real bubbles, one round composer. Not a form.
- Status is plain words in ink with a colored dot or one icon. No tinted pills, no icon in a circle, no small capitals above a title, no boxed essays: the owner reads those as machine-made.
- A buyer's card reads like a home's on Zillow: labels and the heart on the picture, then the budget, one line of numbers, one line for what and where, and who it is. It was a stack of icons and gray lines before, and the owner found that ugly. What does not help to choose somebody from a list stands on their page.
- Few words. One heading, one main button, help next to the thing it explains.
- An LOI says "Submit LOI", "Submit counter" and "Agree to terms for contract preparation". It never says sign, execute, accept offer or escrow opened.

## How it behaves

- Motion takes 0.1 to 0.3 seconds, and stops for people who ask for less of it. What closes leaves as softly as it came, and
  holds nobody up: the next press counts at once.
- On a phone what a page asks for stays at the bottom, and the navigation and the logo make room for it. The way back and the
  tools of the page stay at the top.
- Red is only for what ends or deletes something, in every menu. Reporting somebody does not.
- Everything works with the keyboard, with a visible focus ring. Touch targets are at least 44 px.
- An error keeps what the person typed, says what to do next, and sits where they are looking.
- Empty, loading, offline and refused states are designed, not left over.
- Nothing scrolls sideways or gets cut off at 1440, 1100, 768 or 375 wide.
