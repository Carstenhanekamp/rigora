import type { CollectionConfig } from "payload";

export default {
  slug: "orders",
  fields: [
    { name: "product", type: "relationship", relationTo: "products" },
    { name: "quantity", type: "number" },
  ],
} satisfies CollectionConfig;
