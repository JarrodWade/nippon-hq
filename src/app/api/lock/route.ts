import { GET as signOut } from "../sign-out/route";
import { withSession } from "@/lib/http";

export async function POST(request: Request) {
  return withSession(request, { mutate: true }, () => signOut(request));
}
