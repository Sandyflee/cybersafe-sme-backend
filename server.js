const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// ── RATE LIMITING (simple in-memory) ─────────────────────────
const requestCounts = {};
const RATE_LIMIT = 10; // max requests per IP per hour
const RATE_WINDOW = 60 * 60 * 1000; // 1 hour in ms

function checkRateLimit(ip) {
  const now = Date.now();
  if (!requestCounts[ip]) {
    requestCounts[ip] = { count: 1, resetAt: now + RATE_WINDOW };
    return true;
  }
  if (now > requestCounts[ip].resetAt) {
    requestCounts[ip] = { count: 1, resetAt: now + RATE_WINDOW };
    return true;
  }
  if (requestCounts[ip].count >= RATE_LIMIT) return false;
  requestCounts[ip].count++;
  return true;
}

// Clean up old entries every hour
setInterval(() => {
  const now = Date.now();
  for (const ip in requestCounts) {
    if (now > requestCounts[ip].resetAt) delete requestCounts[ip];
  }
}, RATE_WINDOW);

// ── HEALTH CHECK ──────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({ status: 'CyberSafe SME API is running ✅', version: '3.0' });
});

// ── MAIN REPORT ENDPOINT ──────────────────────────────────────
app.post('/generate', async (req, res) => {
  // Rate limit check
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  if (!checkRateLimit(ip)) {
    return res.status(429).json({
      error: 'Too many requests. You can generate up to 10 reports per hour. Please try again later.'
    });
  }

  const { company, country, sector, companySize, hasPolicy, storesData } = req.body;

  // Validate required fields
  if (!company || !country || !sector || !companySize || !hasPolicy || !storesData) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server configuration error. API key not set.' });
  }

  const prompt = `You are a senior GRC cybersecurity consultant specialising in SME risk assessments.

Generate a professional, tailored GRC Cybersecurity Risk Report for this SME:

Company Name: ${company}
Country: ${country}
Sector: ${sector}
Company Size: ${companySize}
Has Cybersecurity Policy: ${hasPolicy}
Stores Customer/Patient Data: ${storesData}

IMPORTANT: Start your response with a JSON block (inside triple backticks marked as json) with risk scores like this:
\`\`\`json
{"overall":72,"compliance":65,"dataPrivacy":80,"operationalRisk":70,"threatLevel":75}
\`\`\`
All scores out of 100 (higher = more risk). Factor in company size, policy maturity, and data handling in your scores.

Then write the full report with these sections:

## Executive Summary
(Mention company size: ${companySize} and factor in that they ${hasPolicy === 'Yes, we have one' ? 'already have a cybersecurity policy' : hasPolicy === 'Partially' ? 'have partial cybersecurity policies' : 'do not yet have a cybersecurity policy'}, and that they ${storesData === 'No personal data' ? 'do not store personal data' : 'store customer/personal data'})

## Regulatory & Compliance Landscape
(Specific laws for ${country} in the ${sector} sector — e.g. NDPR/Nigeria, POPIA/South Africa, Kenya DPA, PIPEDA/Canada, UK GDPR, HIPAA/US, NHS DSP Toolkit, SRA, CBN Framework, etc.)

## Top 5 Cyber Risks
(Sector and country specific. Each with: Name, Description, Likelihood: High/Medium/Low, Impact: High/Medium/Low, Risk Rating: Critical/High/Medium/Low. Adjust based on company size and maturity.)

## Compliance Gaps
(Tailor to their policy status: ${hasPolicy} and data storage: ${storesData})

## Recommended Controls
(Practical, prioritised — mapped to ISO 27001:2022 or NIST CSF. Scale recommendations to a ${companySize} company.)

## 30-Day Immediate Action Plan
(3 specific, achievable quick wins for a ${companySize} business)

## Conclusion

Be specific, practical, and tailored. Avoid generic advice.`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 2000,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    const data = await response.json();

    if (data.error) {
      return res.status(500).json({ error: data.error.message });
    }

    const text = (data.content || []).map(b => b.text || '').join('\n');
    res.json({ result: text });

  } catch (err) {
    console.error('API error:', err);
    res.status(500).json({ error: 'Failed to generate report. Please try again.' });
  }
});

app.listen(PORT, () => {
  console.log(`CyberSafe SME backend running on port ${PORT}`);
});
