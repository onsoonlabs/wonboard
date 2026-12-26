import { openEditor, test } from "./fixture";
import { checkNarrowBars } from "../helpers/narrow-bars";

test("panel bars fit narrow screens without wrapping button labels", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id, "?view=panel", 320);
  await checkNarrowBars(page);
});
