import assert from "node:assert/strict";
import test from "node:test";
import type { WAMessage } from "@whiskeysockets/baileys";
import {
  extractMessageText,
  extractPhoneFromJid,
  mapIncomingMessage,
  parseWaBaileysCommand,
} from "./events.js";

test("parseWaBaileysCommand accepts only read-only commands", () => {
  assert.deepEqual(
    parseWaBaileysCommand({
      id: "c1",
      cmd: "connect",
      accountId: "acc-1",
      authDir: "C:/tmp/wa",
    }),
    {
      ok: true,
      command: {
        id: "c1",
        cmd: "connect",
        accountId: "acc-1",
        authDir: "C:/tmp/wa",
      },
    },
  );
  assert.equal(parseWaBaileysCommand({ cmd: "status" }).ok, true);
  assert.equal(parseWaBaileysCommand({ cmd: "logout" }).ok, true);
  assert.equal(parseWaBaileysCommand({ cmd: "close" }).ok, true);
});

test("parseWaBaileysCommand rejects send_text and create_group", () => {
  const sendRes = parseWaBaileysCommand({
    cmd: "send_text",
    phone: "0896915391",
    text: "hi",
  });
  assert.equal(sendRes.ok, false);

  const groupRes = parseWaBaileysCommand({
    cmd: "create_group",
    subject: "Test",
  });
  assert.equal(groupRes.ok, false);
});

test("extractPhoneFromJid handles personal, device-suffixed, and group JIDs", () => {
  assert.equal(extractPhoneFromJid("84896915391@s.whatsapp.net"), "84896915391");
  assert.equal(
    extractPhoneFromJid("84896915391:12@s.whatsapp.net"),
    "84896915391",
  );
  assert.equal(extractPhoneFromJid("120363000000@g.us"), "");
});

test("extractMessageText unwraps common and nested WhatsApp messages", () => {
  assert.equal(extractMessageText({ conversation: "hello" }), "hello");
  assert.equal(
    extractMessageText({ extendedTextMessage: { text: "reply" } }),
    "reply",
  );
  assert.equal(
    extractMessageText({
      ephemeralMessage: { message: { imageMessage: { caption: "photo" } } },
    }),
    "photo",
  );
  assert.equal(extractMessageText(null), "");
});

test("mapIncomingMessage maps text message and skips status broadcast", () => {
  const broadcast = {
    key: { id: "b1", remoteJid: "status@broadcast", fromMe: false },
    message: { conversation: "ignored" },
  } as WAMessage;
  assert.equal(mapIncomingMessage("acc-1", broadcast), null);

  const msg = {
    key: { id: "m1", remoteJid: "84896915391@s.whatsapp.net", fromMe: false },
    pushName: "Khach hang",
    message: { conversation: "Cho minh hoi gia" },
    messageTimestamp: 1735600000,
  } as WAMessage;
  assert.deepEqual(mapIncomingMessage("acc-1", msg), {
    type: "incoming_message",
    accountId: "acc-1",
    id: "m1",
    from: "84896915391@s.whatsapp.net",
    phone: "84896915391",
    pushName: "Khach hang",
    text: "Cho minh hoi gia",
    timestamp: 1735600000,
    fromMe: false,
    isGroup: false,
  });
});
