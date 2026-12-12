import { buildConfig } from "payload";
import Orders from "./collections/Orders";
import { Products } from "./collections/Products";

export default buildConfig({
  collections: [Products, Orders],
  secret: process.env.PAYLOAD_SECRET ?? "",
});
