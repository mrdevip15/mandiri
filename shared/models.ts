export type PackageAccessMode = 'public' | 'token' | 'disabled';

export interface PackageAccess {
  archived: boolean;
  accessMode: PackageAccessMode;
}

export interface PackageToken {
  id: string;
  label: string;
  createdAt: string;
  revokedAt: string | null;
  redemptions: number;
}

export type Mode = 'practice' | 'diagnostic' | 'simulation';
export type Scoring = { type: 'single'; correct: number } | { type: 'weighted'; points: number[] };

export interface Question {
  id: string;
  number: number;
  section: string;
  text: string;
  options: string[];
  scoring: Scoring;
  category?: string;
  explanation?: string;
  images: string[];
  level?: number;
}

export interface PackageContent {
  title: string;
  mode: Mode;
  durationMinutes: number | null;
  questions: Question[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'participant' | 'admin';
}

export interface CatalogItem {
  id: string;
  title: string;
  mode: Mode;
  durationMinutes: number | null;
  questionCount: number;
  lock: string | null;
  activeAttempt: string | null;
  best: number | null;
  readOnly: boolean;
}

export interface Review {
  points: number;
  maxPoints: number;
  scoring: Scoring;
  explanation?: string;
}

export interface AttemptQuestion extends Omit<Question, 'scoring' | 'explanation'> {
  choice: number | null;
  elapsedMs: number;
  marked: boolean;
  review?: Review;
}

export interface AttemptView {
  id: string;
  packageId: string;
  title: string;
  mode: Mode;
  startedAt: string;
  deadline: string | null;
  completedAt: string | null;
  readOnly: boolean;
  reason: string | null;
  violations: number;
  position: number;
  passingScore: number | null;
  questions: AttemptQuestion[];
}

export interface ResultRow {
  id: string;
  title: string;
  name: string;
  email: string;
  completedAt: string;
  points: number;
  maxPoints: number;
}

export interface AdminPackage extends PackageAccess {
  id: string;
  title: string;
  mode: Mode;
  published: boolean;
  hasDraft: boolean;
  questionCount: number;
}

export interface Draft extends PackageAccess {
  id: string;
  content: PackageContent;
  revision: number;
  published: boolean;
  hasDraft: boolean;
}

export interface AgentToken {
  id: string;
  label: string;
  createdAt: string;
}
