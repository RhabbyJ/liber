# Design principles

For anything people see. How it is built and which part is for what is in `sections/ui.md`. Where a screen the owner passed and a line here disagree, the screen wins.

## The bar

Zillow and Redfin, exactly: layout, controls, shadows, motion and flow. The guide is their site of today, measured last in December 2026; where the two differ or say nothing, Baymard's research on search pages decides (map and list side by side, filters in one row above them, counts beside the choices). Before building a screen, open the same screen there and match its proportions and behavior. The brand, pictures and words stay ours.

## How it looks

- The green is `#78c457`, the lighter one of the owner's first pictures of the site, and the only one. It fills: main buttons, map pins, counts, bars, the shield of what was checked, the doors of the logo, the line under where you are and under a link. What lies in it is white, as in those pictures: words, numbers, icons, ticks. White is faint on it (2.1:1), so it is bold and never small, and whoever asks their system for more contrast gets ink instead. Ink, `#111116`, draws the rest: all text on white and on the pale greens, icons, and the thin line around what is chosen. There is no darker green: the owner rejected it as text ("it looks cheap"), as borders and icons beside a lighter one, and for a day in December 2026 as the color of the buttons, in the deep green of www.liberdoor.com.
- The logo is the drawn name, in `apps/web/lib/brand.ts`. It is never typed in Inter beside a mark.
- White cards with a soft shadow lie on a light gray ground, under a white bar with the navigation. A detail page is a column of such cards with a card for the next step beside it.
- Type is Inter, 16/24. Prices and titles are heavy (700 to 800), everything around them is quiet. The exact values are in `apps/web/app/styles/tokens.css`.
- Pictures are real photographs of high quality. Clip art, flat illustrations and drawings made in CSS were rejected.
- Photos belong to a seller's property. A picture that is not that exact home says "Sample photo". A buyer's card has, where a home has its photo, a real aerial picture of the places they want, with those places in the green and a white edge.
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
