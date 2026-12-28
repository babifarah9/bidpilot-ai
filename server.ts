import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { mountMarketplace } from "./server/marketplace/index.mjs";
import { DocumentParseError, parseDocumentBuffer } from "./server/documentParser";
import { isDocumentReady } from "./src/utils/documentProcessing";
import { isSyntheticTestPackage, syntheticTestInput } from "./src/utils/syntheticAiTest";
import { AnalysisFailure } from "./server/syntheticAnalysis";
import { isSyntheticProposalRequest } from "./server/syntheticProposal";
import { analyzeLocalSample, generateLocalSampleProposal } from "./server/localSample";
import { reviewSyntheticDraft } from "./server/syntheticReadiness";
import { analyzeOpportunityPackage, generateFullProposalDraft, runProposalReadinessReview } from "./server/geminiService";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;;

  // Marketplace authorization runs BEFORE expensive document body parsing.
  const marketplaceEnabled = await mountMarketplace(app);
  const bodyLimit = marketplaceEnabled ? "10mb" : "50mb";
  app.use(express.json({ limit: bodyLimit }));
  app.use(express.urlencoded({ limit: bodyLimit, extended: true }));

  // --- API ROUTES FIRST ---

  // Health check endpoint
  app.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      service: "BidPilot AI Server",
      timestamp: new Date().toISOString(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY)
    });
  });

  // Document Parse API
  app.post("/api/parse-document", async (req, res) => {
    try {
      const { filename, fileBase64 } = req.body;
      if (typeof filename !== "string" || !filename || typeof fileBase64 !== "string" || !fileBase64) {
        return res.status(400).json({ success: false, error: "Missing filename or fileBase64" });
      }

      const buffer = Buffer.from(fileBase64, "base64");
      const parsed = await parseDocumentBuffer(buffer, filename);

      return res.json({
        success: true,
        filename,
        pageCount: parsed.pageCount,
        sheetCount: parsed.sheetCount,
        sheetsData: parsed.sheetsData,
        textContent: parsed.text,
        isScanned: parsed.isScanned
      });
    } catch (error) {
      if (error instanceof DocumentParseError) {
        return res.status(error.status).json({ success: false, error: error.message });
      }
      console.error("Error parsing document:", marketplaceEnabled ? "Request failed" : error);
      return res.status(500).json({ success: false, error: "Failed to parse document." });
    }
  });

  // Analyze Opportunity Package API
  app.post("/api/analyze-opportunity", async (req, res) => {
    try {
      let { title, solicitationNumber, documents, companyProfile } = req.body;
      const isSyntheticTest = marketplaceEnabled && process.env.MARKETPLACE_AI_TEST_MODE === "true";
      if (!Array.isArray(documents) || documents.length === 0 || !companyProfile) {
  return res.status(400).json({
    success: false,
    error: "Uploaded documents and company profile are required for opportunity analysis"
  });
}

      if (documents.some(doc => !isDocumentReady(doc))) {
        return res.status(422).json({ success: false, error: "Every document must be successfully extracted before AI analysis." });
      }

      if (isSyntheticTest) {
        if (!isSyntheticTestPackage(documents)) {
          return res.status(422).json({ success: false, error: "Limited evaluation accepts only the original synthetic TEST-2027-001 PDF." });
        }
        // Reconstruct every outbound field from fixed, trusted test data.
        // Never forward any client-supplied title, profile, metadata or text in test mode.
        ({ title, solicitationNumber, documents, companyProfile } = syntheticTestInput());
      }
      const analysisResult = res.locals.freeSample ? analyzeLocalSample() : await analyzeOpportunityPackage(
        title || "Uploaded Opportunity Package",
        solicitationNumber || "Not provided",
        documents,
        companyProfile
      );

      return res.json({
        success: true,
        analysis: analysisResult,
        syntheticTest: isSyntheticTest
      });
    } catch (error) {
      console.error("Error analyzing opportunity:", marketplaceEnabled ? "Request failed" : error);
      return res.status(500).json({
  success: false,
  error: error instanceof AnalysisFailure
      ? error.userMessage + " (" + error.code + ")"
      : "Opportunity analysis failed (BP-AI-SERVER)"
});
    }
  });

  // Generate Full Proposal Draft API
  app.post("/api/generate-proposal", async (req, res) => {
    try {
      const { analysis, companyProfile, additionalNotes } = req.body;
      if (!analysis || !companyProfile) {
        return res.status(400).json({ error: "Missing analysis or companyProfile" });
      }

      if (marketplaceEnabled && process.env.MARKETPLACE_AI_TEST_MODE === "true" && !isSyntheticProposalRequest(req.body)) {
        return res.status(422).json({ success: false, error: "Limited evaluation accepts only the analyzed TEST-2027-001 synthetic RFP and no additional instructions." });
      }
      const proposalDraft = res.locals.freeSample ? generateLocalSampleProposal(analysis.opportunityId) : await generateFullProposalDraft(
        analysis,
        companyProfile,
        additionalNotes
      );

      return res.json({
        success: true,
        proposal: proposalDraft,
        proposalDraft
      });
    } catch (error) {
      console.error("Error generating proposal draft:", marketplaceEnabled ? "Request failed" : error);
      return res.status(500).json({
        error: error instanceof AnalysisFailure ? error.userMessage + " (" + error.code + ")" : marketplaceEnabled ? "Failed to generate proposal draft (BP-PROPOSAL-SERVER)" : error instanceof Error ? error.message : "Failed to generate proposal draft"
      });
    }
  });

  // Run Proposal Readiness Review API
  app.post("/api/readiness-review", async (req, res) => {
    try {
      const { analysis, proposal, companyProfile } = req.body;
      if (!analysis || !proposal || !companyProfile) {
        return res.status(400).json({ error: "Missing required parameters for readiness review" });
      }

      if (marketplaceEnabled && process.env.MARKETPLACE_AI_TEST_MODE === "true") {
        const review = reviewSyntheticDraft(req.body);
        if (!review) return res.status(422).json({success: false,error:"Limited evaluation accepts only the TEST-2027-001 synthetic proposal."});
        return res.json({success:true,readinessReview:review});
      }

      const review = await runProposalReadinessReview(
        analysis,
        proposal,
        companyProfile
      );

      return res.json({
        success: true,
        readinessReview: review
      });
    } catch (error) {
      console.error("Error running readiness review:", marketplaceEnabled ? "Request failed" : error);
      return res.status(500).json({
        error: marketplaceEnabled ? "Failed to run readiness review" : error instanceof Error ? error.message : "Failed to run readiness review"
      });
    }
  });

  // --- VITE MIDDLEWARE / STATIC SERVING ---
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    // Never serve the server bundle or its source map as static assets.
    app.use("/assets", express.static(path.join(distPath, "assets")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`BidPilot AI Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(() => { console.error("BidPilot AI startup failed; verify configuration."); process.exit(1); });
