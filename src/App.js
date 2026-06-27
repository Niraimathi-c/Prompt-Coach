import React, { useState } from 'react';
import { Send, RefreshCw, Copy, CheckCircle } from 'lucide-react';

/**
 * PromptCoach AI - Prompt Engineering Practice Platform
 * 
 * Uses Google Gemini API for AI responses and evaluations
 * 
 * Required environment variables:
 * - REACT_APP_GEMINI_API_KEY: Your Google Gemini API key
 * 
 * Get your API key at: https://aistudio.google.com/app/apikey
 */

const PromptCoach = () => {
  const [userPrompt, setUserPrompt] = useState('');
  const [aiResponse, setAiResponse] = useState('');
  const [evaluation, setEvaluation] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('feedback');
  const [copiedId, setCopiedId] = useState(null);

  const challenge = {
    title: "Professional Email: Deadline Extension",
    description: "Generate a professional email requesting a two-day project deadline extension.",
    requirements: [
      "Formal tone",
      "Under 150 words",
      "Explain the reason politely"
    ]
  };

  // JSON Schema that forces Gemini to return exactly the shape the UI expects.
  // With this in place, Gemini's structured output mode does the validation
  // for us, so the parsing code below can stay simple.
  const EVALUATION_SCHEMA = {
    type: "OBJECT",
    properties: {
      overall_score: { type: "INTEGER" },
      clarity: { type: "INTEGER" },
      context: { type: "INTEGER" },
      specificity: { type: "INTEGER" },
      constraints: { type: "INTEGER" },
      role_assignment: { type: "INTEGER" },
      output_format: { type: "INTEGER" },
      completeness: { type: "INTEGER" },
      strengths: { type: "ARRAY", items: { type: "STRING" } },
      weaknesses: { type: "ARRAY", items: { type: "STRING" } },
      learning_tips: { type: "ARRAY", items: { type: "STRING" } },
      improved_prompt: { type: "STRING" }
    },
    required: [
      "overall_score", "clarity", "context", "specificity", "constraints",
      "role_assignment", "output_format", "completeness",
      "strengths", "weaknesses", "learning_tips", "improved_prompt"
    ]
  };

  // Maps a Gemini finishReason into a human-readable explanation.
  // Returns null for a normal, complete stop (the happy path).
  const describeFinishReason = (finishReason) => {
    switch (finishReason) {
      case 'STOP':
      case undefined:
      case null:
        return null;
      case 'MAX_TOKENS':
        return 'The response was cut off because it hit the max token limit.';
      case 'SAFETY':
        return 'The response was blocked by Gemini\'s safety filters.';
      case 'RECITATION':
        return 'The response was blocked due to a recitation concern.';
      case 'OTHER':
        return 'The response stopped for an unspecified reason.';
      default:
        return `The response stopped with reason: ${finishReason}.`;
    }
  };

  // Pulls the text out of a Gemini generateContent response, with null
  // checks at every step of the chain so a malformed/empty candidate can
  // never throw an uncaught exception.
  const extractTextFromCandidate = (data) => {
    const candidate = data?.candidates?.[0];

    if (!candidate) {
      return { text: null, error: 'No candidates were returned by the API.' };
    }

    const finishWarning = describeFinishReason(candidate.finishReason);
    if (finishWarning && candidate.finishReason !== 'MAX_TOKENS') {
      // SAFETY / RECITATION / OTHER mean we likely have no usable content.
      return { text: null, error: finishWarning };
    }

    const text = candidate.content?.parts?.[0]?.text;
    if (!text) {
      return {
        text: null,
        error: finishWarning || 'The response did not contain any text content.'
      };
    }

    // MAX_TOKENS still gives us partial text, so pass it through along
    // with the warning so the caller can decide what to do with it.
    return { text, error: null, warning: finishWarning };
  };

  const handleSubmit = async () => {
    if (!userPrompt.trim()) return;

    setLoading(true);
    try {
      const API_KEY = process.env.REACT_APP_GEMINI_API_KEY;

      if (!API_KEY) {
        alert('Error: REACT_APP_GEMINI_API_KEY environment variable not set');
        setLoading(false);
        return;
      }

      // NOTE: "gemini-3.5-flash" is not a real Gemini model name, so it has
      // been swapped for "gemini-2.0-flash" below. Update this if you're
      // targeting a different/newer Gemini model.
      const MODEL = 'gemini-3.1-flash-lite';

      // ---- 1) Generate the AI response (free-form text, not JSON) ----
      const responseResult = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: userPrompt }
                ]
              }
            ],
            generationConfig: {
              maxOutputTokens: 1000
            }
          })
        }
      );

      if (!responseResult.ok) {
        const errorData = await responseResult.json().catch(() => null);
        console.error('Response API Error:', errorData);
        alert('Error generating response: ' + (errorData?.error?.message || `HTTP ${responseResult.status}`));
        setLoading(false);
        return;
      }

      const responseData = await responseResult.json();
      console.log('Full generateContent API response:', responseData);

      const { text: generatedResponse, error: genError, warning: genWarning } =
        extractTextFromCandidate(responseData);

      if (genError) {
        console.error('Could not extract generated response:', genError, responseData);
        alert('Error: ' + genError);
        setLoading(false);
        return;
      }
      if (genWarning) {
        console.warn('Generated response finished with a warning:', genWarning);
      }

      setAiResponse(generatedResponse);

      // ---- 2) Evaluate the prompt, using structured JSON output ----
      const evaluationPrompt = `You are a prompt engineering evaluator.

Evaluate on 7 dimensions (0-20 each):
- Clarity: Is task understandable?
- Context: Sufficient background?
- Specificity: Precise request?
- Constraints: Limitations specified?
- Role Assignment: AI role defined?
- Output Format: Output structure defined?
- Completeness: All details included?

Challenge: ${challenge.description}
Requirements: ${challenge.requirements.join('; ')}
User Prompt: ${JSON.stringify(userPrompt)}
AI Response: ${JSON.stringify(generatedResponse)}

Provide an overall_score out of 100, scores for each of the 7 dimensions out of 20, lists of strengths, weaknesses, and learning tips, and an improved version of the user's prompt.`;

      const evaluationResult = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: evaluationPrompt }
                ]
              }
            ],
            generationConfig: {
              maxOutputTokens: 2000,
              responseMimeType: "application/json",
              responseSchema: EVALUATION_SCHEMA
            }
          })
        }
      );

      if (!evaluationResult.ok) {
        const errorData = await evaluationResult.json().catch(() => null);
        console.error('Evaluation API Error:', errorData);
        alert('Error evaluating prompt: ' + (errorData?.error?.message || `HTTP ${evaluationResult.status}`));
        setLoading(false);
        return;
      }

      const evaluationData = await evaluationResult.json();
      console.log('Full evaluation API response:', evaluationData);

      const { text: evaluationText, error: evalError, warning: evalWarning } =
        extractTextFromCandidate(evaluationData);

      if (evalError) {
        console.error('Could not extract evaluation text:', evalError, evaluationData);
        alert('Error: ' + evalError);
        setLoading(false);
        return;
      }
      if (evalWarning) {
        console.warn('Evaluation finished with a warning:', evalWarning);
      }

      console.log('Raw evaluation response (should already be clean JSON):', evaluationText);

      try {
        // With responseMimeType + responseSchema, Gemini guarantees valid
        // JSON matching our schema, so this should parse on the first try.
        let parsed;
        try {
          parsed = JSON.parse(evaluationText);
        } catch (parseError) {
          // Extremely unlikely fallback: strip stray markdown fences/whitespace
          // and retry once, in case of an edge-case API quirk.
          console.warn('Direct JSON.parse failed, retrying after cleanup:', parseError.message);
          const fallbackText = evaluationText
            .trim()
            .replace(/```json\s*/gi, '')
            .replace(/```\s*/g, '')
            .trim();
          parsed = JSON.parse(fallbackText);
        }

        console.log('Successfully parsed evaluation:', parsed);

        if (parsed.overall_score === undefined || parsed.overall_score === null) {
          throw new Error('Invalid evaluation: missing overall_score');
        }

        // Defaults retained as a safety net in case any field is ever
        // missing despite the schema (e.g. a future API change).
        const evaluationObj = {
          overall_score: parsed.overall_score ?? 0,
          clarity: parsed.clarity ?? 0,
          context: parsed.context ?? 0,
          specificity: parsed.specificity ?? 0,
          constraints: parsed.constraints ?? 0,
          role_assignment: parsed.role_assignment ?? 0,
          output_format: parsed.output_format ?? 0,
          completeness: parsed.completeness ?? 0,
          strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
          weaknesses: Array.isArray(parsed.weaknesses) ? parsed.weaknesses : [],
          learning_tips: Array.isArray(parsed.learning_tips) ? parsed.learning_tips : [],
          improved_prompt: parsed.improved_prompt ?? ''
        };

        console.log('Final evaluation object:', evaluationObj);
        setEvaluation(evaluationObj);
      } catch (e) {
        console.error("Failed to parse evaluation:", e.message);
        console.error("Raw evaluation text:", evaluationText);
        console.error("Error stack:", e.stack);

        alert(`⚠️ Evaluation Parse Error: ${e.message}\n\nPlease check the browser console (F12) to see the raw response.\n\nThis might be a rate limit or API issue. Try again in a moment.`);
      }
    } catch (error) {
      console.error('Unexpected error:', error);
      alert('Error: ' + error.message);
      setEvaluation(null);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleReset = () => {
    console.log('Resetting state...');
    setUserPrompt('');
    setAiResponse('');
    setEvaluation(null);
    setActiveTab('feedback');
    setCopiedId(null);
    setLoading(false);
  };

  const getScoreColor = (score) => {
    if (score >= 80) return 'text-emerald-600';
    if (score >= 60) return 'text-amber-600';
    return 'text-rose-600';
  };

  const getScoreBg = (score) => {
    if (score >= 80) return 'bg-emerald-50 border-emerald-200';
    if (score >= 60) return 'bg-amber-50 border-amber-200';
    return 'bg-rose-50 border-rose-200';
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
      {/* Header */}
      <header className="border-b border-slate-700 bg-slate-900/50 backdrop-blur">
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">
                PromptCoach AI
              </h1>
              <p className="text-slate-400 text-sm mt-1">Master prompt engineering through deliberate practice</p>
            </div>
            <button
              onClick={handleReset}
              disabled={!userPrompt && !evaluation}
              className="flex items-center gap-2 px-4 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-slate-100 rounded-lg transition"
            >
              <RefreshCw size={18} />
              New Challenge
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Left Panel - Challenge & Input */}
          <div className="flex flex-col gap-6">
            {/* Challenge Card */}
            <div className="bg-slate-800 border border-slate-700 rounded-xl p-6">
              <h2 className="text-lg font-semibold text-slate-100 mb-3">Today's Challenge</h2>
              <h3 className="text-xl font-bold text-blue-400 mb-3">{challenge.title}</h3>
              <p className="text-slate-300 mb-4">{challenge.description}</p>
              
              <div className="bg-slate-900 rounded-lg p-4">
                <p className="text-xs uppercase tracking-wide text-slate-500 mb-2">Requirements</p>
                <ul className="space-y-2">
                  {challenge.requirements.map((req, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-slate-300 text-sm">
                      <span className="text-cyan-400 font-bold mt-0.5">✓</span>
                      {req}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Prompt Editor */}
            <div className="flex flex-col gap-3 flex-1">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-slate-300">Your Prompt</label>
                <span className="text-xs text-slate-500">{userPrompt.length} characters</span>
              </div>
              
              <textarea
                value={userPrompt}
                onChange={(e) => setUserPrompt(e.target.value)}
                placeholder="Write your prompt here. Be clear about what you want, provide context, specify constraints, and define the desired output format..."
                className="flex-1 p-4 bg-slate-700 border border-slate-600 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:border-transparent resize-none"
              />

              <button
                onClick={handleSubmit}
                disabled={!userPrompt.trim() || loading}
                className="flex items-center justify-center gap-2 bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition transform hover:scale-105 active:scale-95"
              >
                <Send size={18} />
                {loading ? 'Evaluating...' : 'Submit Prompt'}
              </button>
            </div>
          </div>

          {/* Right Panel - Results */}
          <div className="flex flex-col gap-6">
            {!evaluation ? (
              <div className="flex-1 flex items-center justify-center bg-slate-800 border border-slate-700 rounded-xl p-8">
                <div className="text-center">
                  <div className="text-5xl mb-3">✨</div>
                  <p className="text-slate-400">Submit your prompt to see AI-generated response and detailed feedback</p>
                </div>
              </div>
            ) : (
              <>
                {/* Score Card */}
                <div className={`border-2 rounded-xl p-6 ${getScoreBg(evaluation.overall_score)}`}>
                  <p className="text-xs uppercase tracking-wide text-slate-600 mb-2">Overall Prompt Score</p>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-5xl font-bold ${getScoreColor(evaluation.overall_score)}`}>
                      {evaluation.overall_score}
                    </span>
                    <span className="text-slate-600 text-lg font-semibold">/ 100</span>
                  </div>
                  <div className="mt-3 w-full bg-slate-300 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        evaluation.overall_score >= 80
                          ? 'bg-emerald-500'
                          : evaluation.overall_score >= 60
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.min(evaluation.overall_score, 100)}%` }}
                    />
                  </div>
                </div>

                {/* Category Scores */}
                <div className="bg-slate-800 border border-slate-700 rounded-xl p-6">
                  <h3 className="text-sm font-semibold text-slate-300 mb-4 uppercase tracking-wide">Evaluation Breakdown</h3>
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: 'Clarity', key: 'clarity' },
                      { label: 'Context', key: 'context' },
                      { label: 'Specificity', key: 'specificity' },
                      { label: 'Constraints', key: 'constraints' },
                      { label: 'Role Assignment', key: 'role_assignment' },
                      { label: 'Output Format', key: 'output_format' },
                      { label: 'Completeness', key: 'completeness' }
                    ].map(({ label, key }) => (
                      <div key={key} className="bg-slate-700 rounded-lg p-3">
                        <p className="text-xs text-slate-400 mb-1">{label}</p>
                        <p className="text-lg font-bold text-cyan-400">{evaluation[key]}/20</p>
                        <div className="w-full bg-slate-600 rounded-full h-1 mt-2">
                          <div
                            className="h-full bg-cyan-500 rounded-full"
                            style={{ width: `${(evaluation[key] / 20) * 100}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Tabs for Feedback Content */}
                <div className="bg-slate-800 border border-slate-700 rounded-xl overflow-hidden">
                  <div className="flex border-b border-slate-700">
                    {[
                      { id: 'feedback', label: 'Feedback' },
                      { id: 'response', label: 'AI Response' },
                      { id: 'improved', label: 'Improved Prompt' }
                    ].map(tab => (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex-1 py-3 px-4 text-sm font-medium transition border-b-2 ${
                          activeTab === tab.id
                            ? 'border-cyan-400 text-cyan-400'
                            : 'border-transparent text-slate-400 hover:text-slate-300'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="p-6 max-h-96 overflow-y-auto">
                    {activeTab === 'feedback' && (
                      <div className="space-y-5">
                        {/* Strengths */}
                        <div>
                          <h4 className="flex items-center gap-2 font-semibold text-emerald-400 mb-3">
                            <CheckCircle size={18} />
                            Strengths
                          </h4>
                          <ul className="space-y-2">
                            {evaluation.strengths?.map((strength, idx) => (
                              <li key={idx} className="flex gap-2 text-slate-300 text-sm">
                                <span className="text-emerald-500 font-bold">✓</span>
                                {strength}
                              </li>
                            ))}
                          </ul>
                        </div>

                        {/* Weaknesses */}
                        <div>
                          <h4 className="flex items-center gap-2 font-semibold text-amber-400 mb-3">
                            <span className="text-lg">⚠</span>
                            Weaknesses
                          </h4>
                          <ul className="space-y-2">
                            {evaluation.weaknesses?.map((weakness, idx) => (
                              <li key={idx} className="flex gap-2 text-slate-300 text-sm">
                                <span className="text-amber-500 font-bold">✗</span>
                                {weakness}
                              </li>
                            ))}
                          </ul>
                        </div>

                        {/* Learning Tips */}
                        <div>
                          <h4 className="font-semibold text-blue-400 mb-3">💡 Learning Tips</h4>
                          <ul className="space-y-2">
                            {evaluation.learning_tips?.map((tip, idx) => (
                              <li key={idx} className="text-slate-300 text-sm">
                                • {tip}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}

                    {activeTab === 'response' && (
                      <div>
                        <div className="bg-slate-700 rounded-lg p-4 text-slate-200 text-sm leading-relaxed">
                          {aiResponse}
                        </div>
                        <button
                          onClick={() => handleCopy(aiResponse, 'response')}
                          className="mt-3 text-xs text-slate-400 hover:text-slate-300 flex items-center gap-1"
                        >
                          <Copy size={14} />
                          {copiedId === 'response' ? 'Copied!' : 'Copy response'}
                        </button>
                      </div>
                    )}

                    {activeTab === 'improved' && (
                      <div>
                        <div className="bg-slate-700 rounded-lg p-4 text-slate-200 text-sm leading-relaxed">
                          {evaluation.improved_prompt}
                        </div>
                        <button
                          onClick={() => handleCopy(evaluation.improved_prompt, 'improved')}
                          className="mt-3 text-xs text-slate-400 hover:text-slate-300 flex items-center gap-1"
                        >
                          <Copy size={14} />
                          {copiedId === 'improved' ? 'Copied!' : 'Copy prompt'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

export default PromptCoach;
