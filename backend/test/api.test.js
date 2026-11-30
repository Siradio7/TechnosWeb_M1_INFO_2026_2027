import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.js";
import { Track } from "../src/models/Track.js";

let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("health sans dépendre de MongoDB", async () => {
  const r = await fetch(base + "/api/health");
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, "ok");
});

test("schémas Mongoose et relation", () => {
  const u = new User({
    name: "Test",
    email: "TEST@example.com",
    password: "12345678",
  });

  assert.equal(u.email, "test@example.com");
  const t = new Track({
    ownerId: new mongoose.Types.ObjectId(),
    title: "Blues",
    originalName: "b.mp3",
    storedName: "x.mp3",
    mimeType: "audio/mpeg",
    size: 42,
  });
  
  assert.equal(t.title, "Blues");
  assert.equal(Track.schema.path("ownerId").options.ref, "User");
});

test("réponse 401 sur route protégée sans en-tête Authorization", async () => {
  const r = await fetch(base + "/api/users/me");
  assert.equal(r.status, 401);
  const json = await r.json();
  assert.equal(json.message, "Authentification requise");
});

test("réponse 401 avec un JWT invalide ou corrompu", async () => {
  const r = await fetch(base + "/api/users/me", {
    headers: { Authorization: "Bearer token-invalide-12345" },
  });
  assert.equal(r.status, 401);
  const json = await r.json();
  assert.equal(json.message, "Jeton invalide ou expiré");
});

test("upload /api/tracks retourne 401 sans authentification", async () => {
  const r = await fetch(base + "/api/tracks", { method: "POST" });
  assert.equal(r.status, 401);
});

test("upload /api/tracks retourne 400 si aucun fichier n'est fourni", async () => {
  // Le SECRET par défaut en test est "tp1-development-secret"
  const jwt = await import("jsonwebtoken");
  const validToken = jwt.default.sign(
    { sub: "fake-user-id" },
    process.env.JWT_SECRET || "tp1-development-secret",
  );

  const r = await fetch(base + "/api/tracks", {
    method: "POST",
    headers: { Authorization: `Bearer ${validToken}` },
  });
  assert.equal(r.status, 400);
  const json = await r.json();
  assert.equal(json.message, "Fichier audio requis");
});

test("upload /api/tracks refuse les types MIME non autorisés (ex: text/plain)", async () => {
  const jwt = await import("jsonwebtoken");
  const validToken = jwt.default.sign(
    { sub: "fake-user-id" },
    process.env.JWT_SECRET || "tp1-development-secret",
  );

  const form = new FormData();
  form.append("audio", new Blob(["ceci est du texte"], { type: "text/plain" }), "test.txt");

  const r = await fetch(base + "/api/tracks", {
    method: "POST",
    headers: { Authorization: `Bearer ${validToken}` },
    body: form,
  });

  assert.equal(r.status, 400);
  const json = await r.json();
  assert.equal(json.message, "Format audio non accepté");
});

