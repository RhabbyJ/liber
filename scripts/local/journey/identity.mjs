import { withoutLookups } from "../lookups.mjs";
import { STRIPE_ENVIRONMENT } from "../stripe.mjs";

export const title = "ID checks and plans";

const PAY = /^http:\/\/127\.0\.0\.1:\d+\/pay\//;
const MANAGE = /^http:\/\/127\.0\.0\.1:\d+\/manage\//;
const ID = /^http:\/\/127\.0\.0\.1:\d+\/id\//;
const STRIPE = STRIPE_ENVIRONMENT.STRIPE_LOCAL_ORIGIN;
/** The stand-in's pages have no scripts to wait for. */
const HERE = { early: true };

/**
 * A buyer and a seller are asked for an ID check where it is needed, pay for it once, and go on where they were. A home is
 * verified by its owner's ID alone, and a monthly plan gives room for more until it is cancelled.
 */
export default async function walk({ db, ...tools }) {
  await withoutLookups(db, () => checks({ db, ...tools }));
}

async function checks({ assert, cast, db, fine, id, open, step }) {
  // The second one: every address is typed by hand here.
  fine(/Largest Contentful Paint/, /50\d \(.*property\/addresses/);
  const [wren, nora, june, admin, otto, ivy] = await Promise.all([cast.buyer("Wren Newcomb", { badges: [] }), cast.seller("Nora Ellison"), cast.buyer("June Alder"), cast.admin(), cast.newcomer("SELLER", { name: "Otto Brandt" }), cast.buyer("Ivy Marlow", { badges: [] })]);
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

  await Promise.all([buy(), sell(), own()]);
  await step("whoever starts selling, too, reads what is still to be paid", async () => {
    const price = "The ID check costs $19, once for buying and selling.";
    for (const [who, isAhead] of [[june, true], [wren, false]]) {
      const page = await open(who, "/account", { width: 375 });
      await page.click("Start selling");
      await page.see("Once we've verified it, you see whole profiles and can invite buyers.");
      assert.equal((await page.text()).includes(price), isAhead, `What ${who.name} reads about the ID check.`);
      await onPhone(page);
    }
    // A page that is not for them doesn't look up what they have paid.
    const page = await open(june, "/seller/properties", { width: 375 });
    await page.click("Start selling");
    await page.see("The ID check costs $19, unless you've had it or it comes with your plan.");
    await onPhone(page);
  });

  async function buy() {
    const phone = await open(wren, "/buyer/profile", { width: 375 });
    await step("a buyer pays, comes back, and can try again without paying again", async () => {
      await phone.click("Publish");
      await phone.see("Your profile is ready.");
      await phone.see("Verify your ID, for $19");
      await onPhone(phone);
      await phone.click("Pay $19 and start");
      await isAt(phone, PAY);
      await phone.click("Pay", HERE);
      await phone.see("Paid. Now show your ID.");
      // Whoever leaves here finds the way back in the account.
      await phone.go("/account", { status: 200 });
      await phone.see("Paid. Show your ID to finish.");
      await phone.click("Finish");
      await phone.see("It has to be the name on your ID.");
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

  async function own() {
    const phone = await open(otto, "/seller/properties/new", { width: 375 });
    const homes = async () => (await db.query(`SELECT id, "ownershipVerificationStatus" AS status FROM public."SellerProperty" WHERE "ownerUserId" = $1 ORDER BY "createdAt"`, [otto.id])).rows;
    const add = async (street) => {
      await phone.fill("Address", street);
      await phone.see("Addresses can't be looked up right now");
      await phone.click("Enter it yourself");
      await phone.fill("ZIP code", "91104");
      await phone.click("House");
      await phone.click("Add home");
      await phone.at(/^\/seller\/properties\/[^/]+\/edit/);
    };
    const plans = async () => (await db.query(`SELECT plan, status, renews FROM public."SellerSubscription" WHERE "userId" = $1`, [otto.id])).rows;
    const street = `411 Otto ${id} Lane`;
    await step("the owner's ID is enough: the county knows the name, and the ID knows the address", async () => {
      await add(street);
      const [home] = await homes();
      // What the record service would have said.
      await db.query(`UPDATE public."SellerProperty" SET "recordOwner" = 'BRANDT OTTO', "recordOwnerVersion" = "identityVersion" WHERE id = $1`, [home.id]);
      await phone.see("The ID check costs $19, once for all your homes.");
      await phone.click("I own this home, or I may sell it for its owner.");
      await phone.click("Verify with my ID");
      await phone.click("Pay $19 and start");
      await isAt(phone, PAY);
      await phone.click("Pay", HERE);
      await phone.click("Start ID check");
      await isAt(phone, ID);
      for (const [label, value] of [["First name on the ID", "OTTO"], ["Last name", "BRANDT"], ["Street on the ID", street.toUpperCase()], ["City on the ID", "PASADENA"], ["ZIP on the ID", "91104"]]) await phone.fill(label, value, HERE);
      await phone.click("Accept this ID", HERE);
      await phone.see("Your ID is verified");
      await phone.click("Continue");
      await phone.see("Ownership verified");
      assert.equal((await homes())[0].status, "APPROVED");
      await phone.go("/", { status: 200 });
      await phone.gone("Verify your home to see whole profiles");
    });
    await step("Free has room for one home, which is said before the press, and a plan begun on the way makes room for the next", async () => {
      await phone.go("/seller/properties", { status: 200 });
      await phone.see("You have 1 home, and Free has room for 1.");
      await phone.click("Add a home");
      await phone.see("Free has room for 1 home");
      await phone.see("Open invites and chats about it end then.");
      await onPhone(phone);
      await phone.go("/pricing", { status: 200 });
      await phone.see("1 home. 3 of 3 invites left in 30 days.");
      await phone.see("Your plan");
      await onPhone(phone);
      await phone.go("/seller/properties/new", { status: 200 });
      await phone.click("Get Plus");
      await phone.see("After that, your card is charged $19 every month until you cancel.");
      await onPhone(phone);
      await phone.click("Continue to payment");
      await phone.see("Tick the box to go on.");
      await phone.click("Charge my card $19 every month until I cancel.");
      await phone.click("Continue to payment");
      await isAt(phone, PAY);
      await phone.click("Pay", HERE);
      await phone.see("Your Plus plan is ready.");
      await onPhone(phone);
      await phone.click("Continue");
      await phone.at("/seller/properties/new");
      await add(`${street.replace("Lane", "Court")}`);
      assert.equal((await homes()).length, 2);
      // His ID names another address, and the county knows nobody here.
      await phone.click("I own this home, or I may sell it for its owner.");
      await phone.click("Verify this home");
      await phone.see("We couldn't match the records for this address.");
      await onPhone(phone);
      await phone.go("/account", { status: 200 });
      await phone.see("Plus, renews");
      assert.deepEqual(await plans(), [{ plan: "PLUS", renews: true, status: "ACTIVE" }]);
    });
    await step("a plan is changed, cancelled and kept on Stripe's page, and the site knows at once", async () => {
      const manage = async (button) => { await phone.click("Manage plan"); await isAt(phone, MANAGE); await phone.click(button, HERE); };
      await phone.go("/pricing", { status: 200 });
      await phone.click("Change to Pro");
      await isAt(phone, MANAGE);
      await phone.click("Confirm", HERE);
      await phone.see("Change to Plus");
      assert.deepEqual(await plans(), [{ plan: "PRO", renews: true, status: "ACTIVE" }]);
      await onPhone(phone);
      await manage("Cancel plan");
      await phone.see("Ends on");
      await onPhone(phone);
      assert.deepEqual(await plans(), [{ plan: "PRO", renews: false, status: "ACTIVE" }]);
      await phone.click("Keep Pro");
      await isAt(phone, MANAGE);
      await phone.click("Don't cancel", HERE);
      await phone.see("Renews on");
    });
    await step("a declined card is asked for again, and a plan that ends takes no home away", async () => {
      const { rows: [{ id: plan }] } = await db.query(`SELECT id FROM public."SellerSubscription" WHERE "userId" = $1`, [otto.id]);
      const happens = async (what) => assert.equal((await fetch(`${STRIPE}/plan/${plan}/${what}`, { method: "POST" })).status, 204);
      await happens("decline");
      await phone.hear("Your payment for Pro failed");
      await phone.go("/pricing", { status: 200 });
      await phone.see("Your last payment failed.");
      await onPhone(phone);
      await phone.click("Update card");
      await isAt(phone, MANAGE);
      await phone.click("Pay with another card", HERE);
      await phone.see("Renews on");
      await phone.gone("Your last payment failed.");
      await happens("renew");
      await happens("refund");
      await phone.go("/pricing", { status: 200 });
      await phone.see("2 homes. 3 of 3 invites left in 30 days.");
      assert.deepEqual((await plans()).map(({ status }) => status), ["ENDED"]);
    });
  }

  async function sell() {
    const desk = await open(nora, `/seller/invite/${june.profileId}?home=${nora.homeIds[0]}`);
    await step("a seller is asked before the first invite, and comes back to the same invite", async () => {
      await desk.see("Verify your ID before your first invite, for $19 once.");
      await desk.click("Verify my ID");
      await desk.click("Pay $19 and start");
      await isAt(desk, PAY);
      await desk.click("Back", HERE);
      await desk.see("Verify your ID, for $19");
      await desk.see("Plus comes with this check");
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
    await step("a photo ID that is deleted by now is not shown as sent, and nobody asks for another one", async () => {
      const [home] = nora.homeIds;
      await db.query(`INSERT INTO public."VerificationDocument" (id, "userId", "uploadedByUserId", "propertyId", "propertyIdentityVersion", "documentType", "ownershipEvidenceKind", "reviewStatus", "storagePath", "uploadedAt", "fileRemovedAt", "updatedAt")
        SELECT gen_random_uuid()::text, "ownerUserId", "ownerUserId", id, "identityVersion", 'OWNERSHIP', 'GOVERNMENT_ID', 'PENDING', 'gone/' || id, now() - interval '90 days', now(), now() FROM public."SellerProperty" WHERE id = $1`, [home]);
      await db.query(`UPDATE public."SellerProperty" SET "ownershipVerificationStatus" = 'NOT_SUBMITTED', "authorityAttestedIdentityVersion" = "identityVersion", "authorityAttestedAt" = now(), "authorityAttestedByUserId" = "ownerUserId", "attestationVersion" = 'test' WHERE id = $1`, [home]);
      await desk.go(`/seller/properties/${home}/edit`);
      await desk.see("Tax bill or deed");
      assert(!(await desk.text()).includes("Photo ID"), "A deleted photo ID is still on the page.");
    });
    await step("somebody who doesn't want to take a selfie shows the ID to an admin instead", async () => {
      const office = await open(admin, `/admin/people/${ivy.id}`);
      await office.click("Verify ID yourself");
      await office.fill("Name on the ID", "Johanna Whitlock");
      await office.click("Mark as verified");
      await office.see("The account says Ivy Marlow");
      await office.fill("Name on the ID", "Ivy Rose Marlow");
      await office.click("Mark as verified");
      await office.gone("Verify ID yourself");
      assert.deepEqual(await checkOf(ivy), [{ nameOnId: "Ivy Rose Marlow", status: "VERIFIED" }]);
      const phone = await open(ivy, "/buyer/badges", { width: 375 });
      await phone.see("ID verified");
      await phone.go("/privacy#id-check", { status: 200 });
      await phone.see("Your ID check");
      await onPhone(phone);
    });
  }
}
