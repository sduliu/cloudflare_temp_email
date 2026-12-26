import { Context } from "hono";
import { handleMailListQuery } from "../common";
import { resolveRawEmailRow } from "../gzip";
import { storeRawMail } from "../email/storage";
import { normalizeAddressDomain } from "../utils";

export default {
    getMails: async (c: Context<HonoCustomType>) => {
        const { address, limit, offset } = c.req.query();
        const addressQuery = address ? `address = ?` : "";
        const addressParams = address ? [address] : [];
        const filterQuerys = [addressQuery].filter((item) => item).join(" and ");
        const finalQuery = filterQuerys.length > 0 ? `where ${filterQuerys}` : "";
        const filterParams = [...addressParams]
        return await handleMailListQuery(c,
            `SELECT * FROM raw_mails ${finalQuery}`,
            `SELECT count(*) as count FROM raw_mails ${finalQuery}`,
            filterParams, limit, offset
        );
    },
    getUnknowMails: async (c: Context<HonoCustomType>) => {
        const { limit, offset } = c.req.query();
        return await handleMailListQuery(c,
            `SELECT * FROM raw_mails where address NOT IN (select name from address) `,
            `SELECT count(*) as count FROM raw_mails`
            + ` where address NOT IN (select name from address) `,
            [], limit, offset
        );
    },
    getMail: async (c: Context<HonoCustomType>) => {
        const { id } = c.req.param();
        const result = await c.env.DB.prepare(
            `SELECT * FROM raw_mails WHERE id = ?`
        ).bind(id).first();
        if (!result) return c.json(null);
        return c.json(await resolveRawEmailRow(c.env.DB, result));
    },
    deleteMail: async (c: Context<HonoCustomType>) => {
        const { id } = c.req.param();
        const { success } = await c.env.DB.prepare(
            `DELETE FROM raw_mails WHERE id = ? `
        ).bind(id).run();
        return c.json({
            success: success
        })
    },
    importMail: async (c: Context<HonoCustomType>) => {
        let body: { source?: string; address?: string; message_id?: string | null; raw?: string };
        try {
            body = await c.req.json();
        } catch {
            return c.json({ success: false, error: "Invalid JSON" }, 400);
        }
        const address = normalizeAddressDomain(String(body.address || "").trim());
        const source = String(body.source || "external@import").trim();
        const raw = String(body.raw || "");
        const messageId = body.message_id ? String(body.message_id).trim() : null;
        if (!address || !raw) {
            return c.json({ success: false, error: "address and raw are required" }, 400);
        }
        if (messageId) {
            const existing = await c.env.DB.prepare(
                `SELECT id FROM raw_mails WHERE address = ? AND message_id = ? LIMIT 1`
            ).bind(address, messageId).first<{ id: number }>();
            if (existing) {
                return c.json({ success: true, deduplicated: true, id: existing.id });
            }
        }
        const { success } = await storeRawMail(c.env, source, address, messageId, raw);
        return c.json({ success });
    }
}
