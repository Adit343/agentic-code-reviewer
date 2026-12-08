import { NextRequest, NextResponse } from 'next/server';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { config } from '@/lib/config';
import { storage } from '@/lib/storage';
import { retrieveChunks } from '@/services/rag/ragIndex';
import { buildSystemPrompt, chatRequestSchema } from '@/services/rag/chatContext';
import { streamAnswer } from '@/services/rag/chatStream';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const body = chatRequestSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      return NextResponse.json({ error: body.error.issues[0]?.message || 'Invalid request' }, { status: 400 });
    }
    const { message, history } = body.data;

    const review = await storage.getReview(id);
    if (!review) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 });
    }

    const findings = await storage.getFindings(id);
    const snapshot = storage.getRepoSnapshot(id);

    if (config.isMockLlm) {
      let mockResponse = '';
      const msgLower = message.toLowerCase();

      const securityFindings = findings.filter(f => f.category === 'security');
      const criticals = findings.filter(f => f.severity === 'critical' || f.severity === 'high');

      if (msgLower.includes('security') || msgLower.includes('vulnerability') || msgLower.includes('vulnerab')) {
        if (securityFindings.length > 0) {
          const sec = securityFindings[0];
          mockResponse = `### 🛡️ Security Vulnerability Analysis\n\n` +
            `Found **${securityFindings.length} security vulnerability finding(s)** in this repository:\n\n` +
            `**1. ${sec.title}** (\`${sec.severity.toUpperCase()}\` severity)\n` +
            `- **Location**: \`${sec.file}:${sec.start_line}\`\n` +
            `- **Rule**: \`${sec.rule}\`\n` +
            `- **Explanation**: ${sec.explanation}\n` +
            `- **Recommended Fix**: ${sec.recommended_fix}\n\n` +
            `**Suggested Patch**:\n\`\`\`typescript\n// Refactored fix for ${sec.rule}\n// Apply in ${sec.file}:${sec.start_line}\n${sec.suggested_patch || sec.recommended_fix}\n\`\`\``;
        } else {
          mockResponse = `### 🛡️ Security Vulnerability Analysis\n\n` +
            `Good news! **0 Security Vulnerabilities** were detected in **${review.repositorySource}**.\n\n` +
            `Total recorded findings in other categories (Quality/Bugs): **${findings.length}**.`;
        }
      } else if (msgLower.includes('critical') || msgLower.includes('high') || msgLower.includes('most')) {
        if (criticals.length > 0) {
          mockResponse = `### 🚨 Top Critical & High Severity Findings (${criticals.length})\n\n` +
            criticals.slice(0, 3).map((f, i) =>
              `**${i + 1}. ${f.title}** (\`${f.severity.toUpperCase()}\` severity)\n` +
              `- **File**: \`${f.file}:${f.start_line}\`\n` +
              `- **Rule**: \`${f.rule}\`\n` +
              `- **Explanation**: ${f.explanation}\n` +
              `- **Recommended Fix**: ${f.recommended_fix}`
            ).join('\n\n');
        } else {
          mockResponse = `No critical or high severity findings were recorded for **${review.repositorySource}**. Total findings: **${findings.length}**.`;
        }
      } else if (msgLower.includes('fix') || msgLower.includes('patch') || msgLower.includes('how to')) {
        const targetFinding = criticals[0] || findings[0];
        if (targetFinding) {
          mockResponse = `### 🛠 How to Fix: ${targetFinding.title}\n\n` +
            `**Location**: \`${targetFinding.file}:${targetFinding.start_line}\`\n\n` +
            `**Explanation**: ${targetFinding.explanation}\n\n` +
            `**Recommended Patch**:\n\`\`\`typescript\n// Refactored fix for ${targetFinding.rule}\n// Apply in ${targetFinding.file}:${targetFinding.start_line}\n${targetFinding.suggested_patch || targetFinding.recommended_fix}\n\`\`\``;
        } else {
          mockResponse = `All security and quality findings look clean for **${review.repositorySource}**!`;
        }
      } else {
        mockResponse = `### 📋 Code Review Summary for ${review.repositorySource}\n\n` +
          `- **Overall Risk Level**: \`${review.summary?.overallRisk?.toUpperCase() || 'NORMAL'}\`\n` +
          `- **Total Findings**: **${findings.length}**\n` +
          `- **Files Scanned**: **${review.summary?.filesAffected || snapshot?.files.length || 0}**\n\n` +
          `Key issues identified include ${findings.slice(0, 2).map(f => `\`${f.title}\``).join(' and ') || 'no major defects'}.\n\n` +
          `*(Note: Add a valid Gemini API key in your \`.env.local\` file to connect to live Gemini 3.6 Flash).*`;
      }

      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(mockResponse));
          controller.close();
        },
      });
      return new Response(stream, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }

    const candidateModels = Array.from(new Set([
      config.geminiChatModel,
      config.geminiModel,
      'gemini-3.8-flash',
      'gemini-3.5-flash',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ])).filter(Boolean);

    const startedAt = Date.now();
    const retrieval = snapshot?.files.length
      ? await retrieveChunks(id, message, snapshot, findings, { history })
      : null;
    if (retrieval) {
      console.info(`[RAG] review=${id} mode=${retrieval.mode} chunks=${retrieval.chunks.length} ms=${Date.now() - startedAt}`);
    }
    // Earlier turns are sent as real messages, never as part of the system prompt.
    const messages = [
      { role: 'system', content: buildSystemPrompt(review, findings, retrieval) },
      ...history.filter((t) => t.content),
      { role: 'user', content: message },
    ];

    const stream = streamAnswer(
      candidateModels,
      (modelName, signal) =>
        new ChatGoogleGenerativeAI({
          apiKey: config.geminiApiKey,
          model: modelName,
          temperature: 0.3,
          streaming: true,
          maxRetries: 0, // falling back to another model replaces retrying
        }).stream(messages, { signal }),
      request.signal
    );

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
        'X-Retrieval-Mode': retrieval?.mode ?? 'none',
      },
    });
  } catch (err) {
    console.error(`[Chat] review=${id} failed:`, err);
    return NextResponse.json({ error: 'Chat request failed' }, { status: 500 });
  }
}
