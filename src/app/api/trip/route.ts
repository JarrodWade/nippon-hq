import { json } from "@/lib/http";
import { stubTrip } from "@/lib/stub";

export async function PATCH() {
  return json({ trip: stubTrip });
}
