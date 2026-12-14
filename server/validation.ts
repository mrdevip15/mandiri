import { z } from 'zod';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

export const idSchema = z.string().uuid();
export const modeSchema = z.enum(['practice', 'diagnostic', 'simulation']);
export const imageUrl = z.url({ protocol: /^https?$/ }).max(2048);
const optionalText = z.string().trim().max(12000).optional();

export const questionSchema = z.object({
  id: idSchema,
  number: z.number().int().positive().max(100000),
  section: z.string().trim().min(1).max(31).regex(/^[^*?:/\\\[\]]+$/).refine(
    name => !name.startsWith("'") && !name.endsWith("'") && name.toLowerCase() !== 'history',
    'Nama bagian tidak bisa digunakan sebagai nama sheet.',
  ),
  text: z.string().min(1).max(12000).refine(text => text.trim().length > 0),
  options: z.array(z.string().min(1).max(4000).refine(text => text.trim().length > 0)).min(2).max(5),
  scoring: z.discriminatedUnion('type', [
    z.object({ type: z.literal('single'), correct: z.number().int().min(0).max(4) }),
    z.object({ type: z.literal('weighted'), points: z.array(z.number().int().min(1).max(5)).length(5) }),
  ]),
  category: optionalText,
  explanation: z.string().max(12000).optional(),
  images: z.array(imageUrl).max(2),
  level: z.number().int().min(1).max(10).optional(),
}).superRefine((question, ctx) => {
  if (question.scoring.type === 'weighted' && question.options.length !== 5) {
    ctx.addIssue({ code: 'custom', path: ['options'], message: 'Soal berbobot membutuhkan lima opsi.' });
  }
  if (question.scoring.type === 'single' && question.scoring.correct >= question.options.length) {
    ctx.addIssue({ code: 'custom', path: ['scoring'], message: 'Kunci menunjuk opsi kosong.' });
  }
});

export const settingsSchema = z.object({
  title: z.string().trim().min(1).max(180),
  mode: modeSchema,
  durationMinutes: z.number().int().min(1).max(600).nullable(),
});

export const contentSchema = settingsSchema.extend({
  questions: z.array(questionSchema).max(1000),
}).superRefine((content, ctx) => {
  const sections = new Map<string, { name: string; type: string; numbers: Set<number> }>();
  const ids = new Set<string>();
  let previousSection: string | undefined;
  content.questions.forEach((question, index) => {
    const path = ['questions', index];
    if (ids.has(question.id)) ctx.addIssue({ code: 'custom', path, message: 'ID soal berulang.' });
    ids.add(question.id);
    const name = question.section.toLowerCase();
    const section = sections.get(name);
    if (!section) {
      sections.set(name, { name: question.section, type: question.scoring.type, numbers: new Set([question.number]) });
    } else {
      if (section.type !== question.scoring.type || section.name !== question.section) {
        ctx.addIssue({ code: 'custom', path, message: 'Nama dan tipe penilaian harus konsisten dalam satu bagian.' });
      }
      if (section.numbers.has(question.number)) {
        ctx.addIssue({ code: 'custom', path, message: 'Nomor soal berulang dalam bagian.' });
      }
      if (previousSection !== name) {
        ctx.addIssue({ code: 'custom', path, message: 'Soal dalam satu bagian harus berurutan.' });
      }
      section.numbers.add(question.number);
    }
    previousSection = name;
  });
});

export function publicationIssues(content: z.infer<typeof contentSchema>) {
  const issues = [];
  if (!content.questions.length) issues.push('Paket harus memiliki minimal satu soal.');
  if (content.mode !== 'diagnostic' && content.durationMinutes === null) issues.push('Isi durasi ujian.');
  return issues;
}

export const emailSchema = z.string().trim().max(254).email().transform(email => email.toLowerCase());
export const passwordSchema = z.string().min(8, 'Password minimal 8 karakter.').max(128);
