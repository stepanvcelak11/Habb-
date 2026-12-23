import {
  Apple, Bed, Bike, BookOpen, Brain, CandyOff, Check, Coffee, Droplet, Dumbbell, Flag, Flame, Footprints, HeartPulse, Languages,
  Leaf, Moon, Mountain, Music, Paintbrush, PenLine, Phone, PiggyBank, Pill, Salad, ShowerHead, Snowflake, Sparkles, Sun, Trophy, WineOff,
} from 'lucide-react';

export const ICONS = {
  check: Check, droplet: Droplet, book: BookOpen, dumbbell: Dumbbell, footprints: Footprints, bike: Bike, mountain: Mountain, 'heart-pulse': HeartPulse,
  brain: Brain, moon: Moon, bed: Bed, sun: Sun, music: Music, paintbrush: Paintbrush, pen: PenLine, languages: Languages, leaf: Leaf, salad: Salad,
  apple: Apple, 'candy-off': CandyOff, 'wine-off': WineOff, coffee: Coffee, pill: Pill, phone: Phone, sparkles: Sparkles, shower: ShowerHead,
  'piggy-bank': PiggyBank, flame: Flame, flag: Flag, trophy: Trophy, snowflake: Snowflake,
};
export function HabitIcon({ name, size = 22, className }: { name: string; size?: number; className?: string }) {
  const I = ICONS[name as keyof typeof ICONS] ?? Check;
  return <I size={size} className={className} aria-hidden />;
}
