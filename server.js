{
  "name": "quill-auth",
  "version": "2.0.0",
  "description": "Quill v2 — agentic notes with Supabase auth, per-user persistence, and an always-on scheduler.",
  "type": "module",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "dev": "node --watch server.js",
    "build": "esbuild src/app.jsx --bundle --minify --format=iife --platform=browser --outfile=public/app.js --loader:.jsx=jsx --define:process.env.NODE_ENV='\"production\"'"
  },
  "engines": { "node": ">=18" },
  "dependencies": {
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "jose": "^5.9.6",
    "pg": "^8.13.1"
  },
  "devDependencies": {
    "@supabase/supabase-js": "^2.45.4",
    "esbuild": "^0.21.5",
    "pg-mem": "^3.0.5",
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  }
}
