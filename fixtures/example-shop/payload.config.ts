import { buildConfig } from "payload";
import Orders from "./collections/Orders";
import { Products } from "./collections/Products";
import { Settings } from "./globals/Settings";

export default buildConfig({
  collections: [Products, Orders],
  globals: [Settings],
  secret: process.env.PAYLOAD_SECRET ?? "",
});
