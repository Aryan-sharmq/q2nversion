import { jwtVerify } from "jose";

const secret = () => new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET || "");

/* Supabase access tokens are HS256 JWTs signed with the project's JWT secret.
   We verify locally (no network call) and trust payload.sub as the user id. */
export async function verifyToken(token) {
  const { payload } = await jwtVerify(token, secret());
  if (!payload.sub) throw new Error("no subject");
  return payload;
}

export function requireAuth() {
  return async (req, res, next) => {
    try {
      const h = req.headers.authorization || "";
      const token = h.startsWith("Bearer ") ? h.slice(7) : null;
      if (!token) return res.status(401).json({ error: "not signed in" });
      const payload = await verifyToken(token);
      req.userId = payload.sub;
      req.userEmail = payload.email || "";
      next();
    } catch (e) {
      res.status(401).json({ error: "invalid session" });
    }
  };
}
