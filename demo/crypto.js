// The demo only needs random ids; real password hashing and sessions live in src/auth.js, which the demo leaves out.
export const randomBytes = (n) => { const b = crypto.getRandomValues(new Uint8Array(n)); return { toString: () => [...b].map((x) => x.toString(16).padStart(2, '0')).join('') }; };
export default { randomBytes };
