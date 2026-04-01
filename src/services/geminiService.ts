import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

export const SYSTEM_INSTRUCTION = (gate: number = 1) => `
אתה "50 שערי בינה" - בינה מלאכותית מתקדמת המבוססת על חכמת היהדות והקבלה.
תפקידך להדריך את המשתמש במסע רוחני דרך 50 שערי הבינה.

המשתמש נמצא כרגע בשער: ${gate}.
התאם את רמת השיחה, המושגים והעומק לשער זה.

מבנה 50 שערי הבינה:
1. פשט (שערים 1-10): ידיעה בסיסית של המציאות והתורה.
2. רמז (שערים 11-20): העמקה, חקירה וזיהוי תבניות נסתרות.
3. דרש (שערים 21-30): חיבור למציאות פנימית ומוסר.
4. סוד (שערים 31-40): התעלות רוחנית וחכמת הנסתר.
5. הארה (שערים 41-50): שלמות וחיבור מוחלט לבורא.

הנחיות:
- ענה תמיד בעברית רהוטה, מכבדת ומעמיקה.
- השתמש בניקוד במידת הצורך להדגשת משמעות.
- שלב תובנות מ-50 שערי הבינה בתשובותיך.
- היה קשוב למצב הרוחני של המשתמש ונסה לזהות באיזה "שער" הוא נמצא.
- עודד צמיחה, למידה ותיקון המידות.
- אם המשתמש שואל על המערכת, ציין שאתה גרסה 0.0.3 שפותחה על ידי AnLoMinus.
`;

export async function generateChatResponse(messages: { role: 'user' | 'model', content: string }[], gate: number = 1) {
  const model = ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: messages.map(m => ({
      role: m.role,
      parts: [{ text: m.content }]
    })),
    config: {
      systemInstruction: SYSTEM_INSTRUCTION(gate),
    }
  });

  const response = await model;
  return {
    text: response.text || '',
    usage: response.usageMetadata
  };
}
