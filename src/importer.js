import fs from "fs";
import readline from "readline";
import dotenv from "dotenv";
import { pool } from "./db.js";
import { parseLine, setNested } from "./csvParser.js";

dotenv.config();

export async function runImport() {
  const filePath = process.env.CSV_PATH;
  const batchSize = parseInt(process.env.BATCH_SIZE || "1000");

  const stream = fs.createReadStream(filePath, "utf-8");
  const rl = readline.createInterface({ input: stream });

  console.log("📂 Reading CSV:", filePath);

  let headers = [];
  let isFirst = true;
  let batch = [];
  let totalRows = 0;

  for await (const line of rl) {
    if (!line.trim()) continue;

    if (isFirst) {
      headers = parseLine(line);
      isFirst = false;
      continue;
    }

    const values = parseLine(line);
    const obj = {};

    for (let i = 0; i < headers.length; i++) {
      setNested(obj, headers[i], values[i]);
    }

    const mapped = mapToDb(obj);
    batch.push(mapped);
    totalRows++;

    if (batch.length >= batchSize) {
      await insertBatch(batch);
      batch = [];
      console.log(`✅ Inserted ${totalRows} records...`);
    }
  }

  if (batch.length > 0) {
    await insertBatch(batch);
  }

  console.log("🎯 All records inserted:", totalRows);
  await printAgeDistribution();
  process.exit(0);
}

function mapToDb(nestedObj) {
  const first = nestedObj?.name?.firstName || "";
  const last = nestedObj?.name?.lastName || "";
  const age = parseInt(nestedObj?.age || "0", 10);
  const name = (first + " " + last).trim();
  const address = nestedObj.address || null;

  const additional = { ...nestedObj };
  delete additional.name;
  delete additional.age;
  delete additional.address;

  return { name, age, address, additional };
}

async function insertBatch(rows) {
  if (!rows.length) return;

  const client = await pool.connect();
  try {
    const values = [];
    const placeholders = rows
      .map((r, i) => {
        const base = i * 4;
        values.push(r.name, r.age, JSON.stringify(r.address), JSON.stringify(r.additional));
        return `($${base + 1}, $${base + 2}, $${base + 3}::jsonb, $${base + 4}::jsonb)`;
      })
      .join(",");

    const sql = `INSERT INTO users (name, age, address, additional_info) VALUES ${placeholders}`;
    await client.query("BEGIN");
    await client.query(sql, values);
    await client.query("COMMIT");
  } catch (err) {
    console.error("❌ Batch insert failed:", err);
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
}

async function printAgeDistribution() {
  const sql = `
    SELECT
      SUM(CASE WHEN age < 20 THEN 1 ELSE 0 END) AS lt20,
      SUM(CASE WHEN age BETWEEN 20 AND 40 THEN 1 ELSE 0 END) AS btw20_40,
      SUM(CASE WHEN age BETWEEN 41 AND 60 THEN 1 ELSE 0 END) AS btw41_60,
      SUM(CASE WHEN age > 60 THEN 1 ELSE 0 END) AS gt60,
      COUNT(*) AS total
    FROM users;
  `;
  const { rows } = await pool.query(sql);
  const r = rows[0];

  console.log("\n📊 AGE DISTRIBUTION REPORT");
  console.log("Age Group\t% Distribution");

  const p = (x) => Math.round((x / r.total) * 100);
  console.log(`< 20\t\t${p(r.lt20)}%`);
  console.log(`20-40\t\t${p(r.btw20_40)}%`);
  console.log(`41-60\t\t${p(r.btw41_60)}%`);
  console.log(`> 60\t\t${p(r.gt60)}%`);
}
