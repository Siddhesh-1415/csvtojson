import express from "express";
import dotenv from "dotenv";
import { runImport } from "./importer.js";

dotenv.config();
const app = express();

app.post("/import", async (req, res) => {
  try {
    await runImport();
    res.json({ message: "Import complete" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
