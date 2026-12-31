export const title = "ID checks";

const PAY = /^http:\/\/127\.0\.0\.1:\d+\/pay\//;
const ID = /^http:\/\/127\.0\.0\.1:\d+\/id\//;
/** The stand-in's pages have no scripts to wait for. */
const HERE = { early: true };

/** A buyer and a seller are asked for an ID check where it is needed, pay for it once, and go on where they were. */
export default async function walk({ assert, cast, db, fine, open, step }) {
  fine(/Largest Contentful Paint/);
  const [wren, nora, june, admin] = await Promise.all([cast.buyer("Wren Newcomb", { badges: [] }), cast.seller("Nora Ellison"), cast.buyer("June Alder"), cast.admin()]);
  await db.query(`UPDATE public."BuyerProfile" SET status = 'DRAFT', "publishedAt" = NULL WHERE id = $1`, [wren.profileId]);
  const checkOf = async ({ id }) => (await db.query(`SELECT status, "nameOnId" FROM public."IdentityCheck" WHERE "userId" = $1`, [id])).rows;
  const profileOf = async ({ profileId }) => (await db.query(`SELECT status FROM public."BuyerProfile" WHERE id = $1`, [profileId])).rows[0].status;
  /** On another site the page helpers are not to be used for whole addresses, so ask the browser itself. */
  const isAt = async (page, where) => {
    for (let tries = 0; tries < 150; tries += 1) {
      if (where.test(await page.evaluate("location.href").catch(() => ""))) return;
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    }
    assert.fail(`It never came to ${where}, but stands at ${await page.evaluate("location.href")}.`);
  };
  const onPhone = async (page) => assert(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "The page is wider than the phone.");

  await Promise.all([buy(), sell()]);

  async function buy() {
    const phone = await open(wren, "/account/identity", { width: 375 });
    await step("a buyer pays, comes back, and can try again without paying again", async () => {
      await phone.see("Verify your ID once, for $19");
      await onPhone(phone);
      await phone.click("Pay $19 and start");
      await isAt(phone, PAY);
      await phone.click("Pay", HERE);
      await phone.see("Paid. Now show your ID.");
      await phone.click("Start ID check");
      await isAt(phone, ID);
      await phone.click("Refuse: expired", HERE);
      await phone.hear("That ID has expired.");
      await onPhone(phone);
      await phone.click("Try again");
      await isAt(phone, ID);
    });
    await step("the name on the ID counts, and the profile goes online with the badge", async () => {
      await phone.fill("First name on the ID", "WREN ADA", HERE);
      await phone.fill("Last name", "NEWCOMBE", HERE);
      await phone.click("Accept this ID", HERE);
      await phone.hear("The names don't match");
      await onPhone(phone);
      await phone.click("Use Wren Ada Newcombe");
      await phone.see("Your ID is verified");
      assert.equal(await profileOf(wren), "DRAFT");
      await phone.click("Publish my profile");
      await phone.at("/buyer/profile");
      assert.equal(await profileOf(wren), "ACTIVE");
      assert.deepEqual(await checkOf(wren), [{ nameOnId: "WREN ADA NEWCOMBE", status: "VERIFIED" }]);
      await phone.go("/buyer/badges", { status: 200 });
      await phone.see("ID verified");
    });
    await step("a check that ends soon can be renewed, and the badge goes on", async () => {
      await db.query(`UPDATE public."IdentityCheck" SET "expiresAt" = timezone('utc', now()) + interval '10 days' WHERE "userId" = $1`, [wren.id]);
      await db.query(`UPDATE public."BuyerBadge" SET "expiresAt" = timezone('utc', now()) + interval '10 days' WHERE "buyerProfileId" = $1`, [wren.profileId]);
      await phone.go("/buyer/badges", { status: 200 });
      await onPhone(phone);
      await phone.click("Verify my ID again");
      await phone.see("Your ID is verified");
      await onPhone(phone);
      await phone.click("Renew for $19");
      await isAt(phone, PAY);
      await phone.click("Pay", HERE);
      await phone.click("Start ID check");
      await isAt(phone, ID);
      await phone.fill("First name on the ID", "WREN ADA", HERE);
      await phone.fill("Last name", "NEWCOMBE", HERE);
      await phone.click("Accept this ID", HERE);
      await phone.see("Your ID is verified");
      await phone.gone("Renew for $19");
      const { rows } = await db.query(`SELECT status, "expiresAt" > now() + interval '300 days' AS renewed FROM public."BuyerBadge" WHERE "buyerProfileId" = $1 ORDER BY "grantedAt"`, [wren.profileId]);
      assert.deepEqual(rows, [{ renewed: false, status: "REVOKED" }, { renewed: true, status: "ACTIVE" }]);
      await phone.click("Continue");
      await phone.at("/buyer/badges");
    });
  }

  async function sell() {
    const desk = await open(nora, `/seller/invite/${june.profileId}?home=${nora.homeIds[0]}`);
    await step("a seller is asked before the first invite, and comes back to the same invite", async () => {
      await desk.click("Send invite");
      await desk.click("Verify my ID");
      await desk.click("Pay $19 and start");
      await isAt(desk, PAY);
      await desk.click("Back", HERE);
      await desk.see("Verify your ID once, for $19");
      assert.deepEqual(await checkOf(nora), [{ nameOnId: null, status: "UNPAID" }]);
      await desk.click("Pay $19 and start");
      await isAt(desk, PAY);
      await desk.click("Pay", HERE);
      await desk.click("Start ID check");
      await isAt(desk, ID);
      await desk.fill("First name on the ID", "NORA", HERE);
      await desk.fill("Last name", "ELLISON", HERE);
      await desk.click("Accept it after ten seconds", HERE);
      await desk.see("Stripe is checking your ID");
      await desk.hear("Your ID is verified");
      await desk.click("Continue");
      await desk.at(/^\/seller\/invite\//);
      await desk.click("Send invite");
      await desk.at(/^\/messages\//);
      await desk.see("Waiting for June until");
    });
    await step("an admin who decides about a home sees the name on the ID", async () => {
      const office = await open(admin, `/admin/homes/${nora.homeIds[0]}`);
      await office.see("Nora Ellison");
    });
  }
}
