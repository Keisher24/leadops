import { test as setup } from "@playwright/test";
import { ROLE_STATE, signIn } from "./helpers";

for (const [email, path] of Object.entries(ROLE_STATE)) {
  setup(`sign in as ${email}`, async ({ page }) => {
    await signIn(page, email);
    await page.context().storageState({ path });
  });
}
