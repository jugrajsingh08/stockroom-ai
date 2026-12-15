import { z } from "zod";
export const sku = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{0,49}$/);
export const amount = z.number().min(0).max(99999999).multipleOf(0.01);
export const stock = z.number().int().min(0).max(10000000);
export const product = z.strictObject({
  sku,
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(80),
  price: amount,
  source_url: z
    .url({ protocol: /^https$/ })
    .max(1000)
    .refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password && !url.search && !url.hash;
    }, "Use a public HTTPS link without credentials, query or fragment"),
});
