import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

test("ambiguous operational and Visit RPC failures are acknowledged without retry, legacy dispatch or raw error leakage", async (t) => {
  const bundle = await build({
    entryPoints: [
      fileURLToPath(new URL("../../bot/src/index.ts", import.meta.url)),
    ],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    external: ["cloudflare:workers"],
  });
  const messages = [];
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "fault-api",
          modules: true,
          compatibilityDate: "2026-11-02",
          // Test-only named binding fault injector, never deployed or configured by env.
          script: `import { WorkerEntrypoint } from 'cloudflare:workers';
        let calls=0,legacyCreates=0,wizardPeeks=0,wizardWrites=0;
        export class BotIdentity extends WorkerEntrypoint {
          async telegram(){calls++;throw new Error('sensitive database failure');}
          async createOutlet(){legacyCreates++;throw new Error('unsafe legacy dispatch');}
          async me(){return {ok:true,data:null};}
          async demoStatus(){return {ok:false,code:'disabled'};}
          async visitWizard(_actor,input){
            if(input.action==='peek'){wizardPeeks++;return {ok:true,data:{context:'real:u',draft:{draftKey:'11111111-1111-4111-8111-111111111111',revision:7,step:'review',payload:{},expiresAt:Date.now()+60000}}};}
            wizardWrites++;throw new Error('sensitive unknown Visit commit');
          }
        }
        export default {fetch(){return Response.json({calls,legacyCreates,wizardPeeks,wizardWrites});}};`,
        },
        {
          name: "bot",
          modules: true,
          compatibilityDate: "2026-11-02",
          script: bundle.outputFiles[0].text,
          bindings: {
            TELEGRAM_BOT_TOKEN: "123:synthetic",
            TELEGRAM_WEBHOOK_SECRET: "synthetic",
          },
          serviceBindings: {
            IDENTITY: { name: "fault-api", entrypoint: "BotIdentity" },
          },
          outboundService: async (req) => {
            if (req.url.endsWith("/getMe"))
              return Response.json({
                ok: true,
                result: {
                  id: 123,
                  is_bot: true,
                  first_name: "Test",
                  username: "test_bot",
                },
              });
            const body = await req.json();
            if (req.url.endsWith("/setMyCommands"))
              return Response.json({ ok: true, result: true });
            messages.push(body.text);
            return Response.json({
              ok: true,
              result: {
                message_id: 1,
                date: 1,
                chat: { id: 1, type: "private" },
                text: body.text,
              },
            });
          },
        },
      ],
    })
  );
  t.after(() => mf.dispose());
  const bot = await mf.getWorker("bot");
  const response = await bot.fetch("https://bot/", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": "synthetic" },
    body: JSON.stringify({
      update_id: 1,
      message: {
        message_id: 1,
        date: 1,
        chat: { id: 1, type: "private" },
        from: { id: 1, first_name: "Synthetic", is_bot: false },
        text: "/tambahoutlet 001 002 Synthetic",
        entities: [{ type: "bot_command", offset: 0, length: 13 }],
      },
    }),
  });
  assert.equal(response.status, 200);
  assert.equal(messages.length, 1);
  // An uncertain write needs a list check before the user tries again.
  assert.match(
    messages[0],
    /\b(?:hasil|status|perubahan|penyimpanan)\b[^.!?\n]*\b(?:belum|tidak)\s+(?:pasti|jelas|diketahui|bisa dipastikan)\b/i
  );
  assert.match(
    messages[0],
    /\b(?:cek|periksa|lihat)\b[^.!?\n]*\bdaftar\b[^.!?\n]*\bsebelum\b[^.!?\n]*\b(?:(?:mencoba|coba|mengirim|kirim)\s+(?:lagi|ulang|kembali)|mengulangi|ulangi)\b/i
  );
  assert.doesNotMatch(messages[0], /sensitive|database failure/i);
  const api = await mf.getWorker("fault-api");
  assert.deepEqual(await (await api.fetch("https://test/")).json(), {
    calls: 1,
    legacyCreates: 0,
    wizardPeeks: 0,
    wizardWrites: 0,
  });
  messages.length = 0;
  const confirmation = await bot.fetch("https://bot/", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": "synthetic" },
    body: JSON.stringify({
      update_id: 2,
      message: {
        message_id: 2,
        date: 1,
        chat: { id: 1, type: "private" },
        from: { id: 1, first_name: "Synthetic", is_bot: false },
        text: "/konfirmasi",
        entities: [{ type: "bot_command", offset: 0, length: 11 }],
      },
    }),
  });
  assert.equal(confirmation.status, 200);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /belum pasti/);
  assert.match(messages[0], /\/konfirmasi/);
  assert.doesNotMatch(
    messages[0],
    /sensitive|unknown Visit commit|database failure/i
  );
  assert.deepEqual(await (await api.fetch("https://test/")).json(), {
    calls: 1,
    legacyCreates: 0,
    wizardPeeks: 1,
    wizardWrites: 1,
  });
});
