import { z } from "zod";

// How treg answers are read. A field a provider leaves out, or sends in
// another type, reads as null: one odd field must not fail a call that is
// already paid for.
export const text = z
  .string()
  .nullish()
  .catch(null)
  .transform((value) => value ?? null);
export const count = z
  .number()
  .nullish()
  .catch(null)
  .transform((value) => value ?? null);
export const flag = z
  .boolean()
  .nullish()
  .catch(null)
  .transform((value) => value ?? null);
/** An id a provider may send as a number. */
export const idText = z
  .union([z.string(), z.number()])
  .nullish()
  .catch(null)
  .transform((value) => (value == null ? null : String(value)));
export const textList = z
  .array(z.string())
  .nullish()
  .catch(null)
  .transform((value) => value ?? []);

const recipeMeta = z.object({ warnings: textList }).nullish().catch(null);

/**
 * The answer of a crawl4ai.* tool: its rows, and the provider's notes on what
 * it read, such as which page a name matched. treg's catalog shows the notes
 * under `data`; older answers carried them at the top.
 */
export function recipeAnswer<Row extends z.ZodType>(row: Row) {
  return z
    .object({
      meta: recipeMeta,
      data: z.object({ meta: recipeMeta }).nullish().catch(null),
      rows: z.array(row),
    })
    .transform((answer) => ({
      rows: answer.rows,
      providerNotes: (
        answer.data?.meta?.warnings ??
        answer.meta?.warnings ??
        []
      ).map((note) => note.replace(/^module: [\w-]+: /, "")),
    }));
}
