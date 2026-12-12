/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  PORTFOLIO_CONFIG — the ONE place to edit your content.
 * ─────────────────────────────────────────────────────────────────────────────
 *  Everything the visitor sees (names, copy, skills, projects, thumbnails,
 *  links, chart values, chapter names and timeline positions) comes from here.
 *
 *  • Anything in [SQUARE BRACKETS] is a placeholder — replace it.
 *  • Empty URL strings ("") render as disabled buttons, never as dead links.
 *  • `image: ""` generates a neutral placeholder thumbnail automatically.
 *  • Chapter `start` values are progress positions (0 → 1). Each chapter ends
 *    where the next one begins. Keep them ascending, first one at 0.
 *  • Nothing here is a real achievement, duration or metric — add your own.
 */

export type ChapterId =
  | "intro"
  | "fly"
  | "about"
  | "skills"
  | "projects"
  | "data"
  | "contact";

export interface ChapterConfig {
  id: ChapterId;
  name: string;
  start: number;
}

export interface SkillGroup {
  category: string;
  items: string[];
}

export interface ProjectConfig {
  title: string;
  description: string;
  technologies: string[];
  /** Thumbnail URL. Leave "" to auto-generate a placeholder. */
  image: string;
  caseStudyUrl: string;
  liveUrl: string;
  /** Accent colour used when the 3D object is highlighted. */
  accent: string;
}

export interface ChartSeries {
  label: string;
  color: string;
  /** One value per entry in `xLabels`. */
  values: number[];
}

export interface PortfolioConfig {
  owner: {
    name: string;
    shortName: string;
    role: string;
    location: string;
    experience: string;
  };
  /** Tokens: {name} and {role} are replaced from `owner`. */
  introLines: string[];
  chapters: ChapterConfig[];
  about: {
    heading: string;
    description: string;
    interests: string[];
  };
  skills: SkillGroup[];
  projects: ProjectConfig[];
  chart: {
    title: string;
    yLabel: string;
    xLabels: string[];
    max: number;
    isPlaceholder: boolean;
    series: ChartSeries[];
  };
  contact: {
    heading: string;
    email: string;
    github: string;
    linkedin: string;
    /** Path/URL to a downloadable résumé (PDF). Leave "" to hide. */
    resume: string;
  };
  motion: {
    /** Auto-travel speed in Simulation mode (progress units / second). */
    simRate: number;
    /** Progress added per wheel pixel. */
    wheelSensitivity: number;
    /** Progress added per touch-drag pixel. */
    touchSensitivity: number;
  };
}

export const PORTFOLIO_CONFIG: PortfolioConfig = {
  owner: {
    name: "Priyanshu Tiwari",
    shortName: "Priyanshu Tiwari",
    role: "I'm a Software Engineer",
    location: "Kolkata",
    experience: "3+",
  },

  introLines: [
    "Hiiii...",
    "{name} — PORTFOLIO",
    "{role}",
    "With 3+ Years of experience.",
    "LET'S EXPLORE MY WORK",

  ],

  // Progress positions are editable. Each chapter ends where the next begins.
  chapters: [
    { id: "intro", name: "Intro", start: 0.0 },
    { id: "fly", name: "Fly-through", start: 0.14 },
    { id: "about", name: "About", start: 0.28 },
    { id: "skills", name: "Skills", start: 0.42 },
    { id: "projects", name: "Projects", start: 0.56 },
    { id: "data", name: "Data", start: 0.8 },
    { id: "contact", name: "Contact", start: 0.95 },
  ],

  about: {
    heading: "[ABOUT HEADING]",
    description:
      "[YOUR BIOGRAPHY — two or three sentences about who you are, what you build and how you like to work.]",
    interests: ["[INTEREST 1]", "[INTEREST 2]", "[INTEREST 3]"],
  },

  skills: [
    {
      category: "Frontend",
      items: ["HTML", "CSS", "JavaScript", "TypeScript", "React"],
    },
    {
      category: "Backend",
      items: ["Node.js", "REST APIs", "SQL", "[ADD SKILL]"],
    },
    {
      category: "Creative Development",
      items: ["Three.js", "WebGL", "GLSL", "GSAP"],
    },
    {
      category: "Design",
      items: ["Figma", "Typography", "Motion design", "[ADD SKILL]"],
    },
    {
      category: "DevOps / Cloud",
      items: ["Git", "CI/CD", "Docker", "[ADD SKILL]"],
    },
  ],

  projects: [
    {
      title: "[PROJECT NAME 01]",
      description:
        "[PROJECT DESCRIPTION — what it is, who it is for and what you built.]",
      technologies: ["JavaScript", "Three.js"],
      image: "",
      caseStudyUrl: "",
      liveUrl: "",
      accent: "#D9564A",
    },
    {
      title: "[PROJECT NAME 02]",
      description:
        "[PROJECT DESCRIPTION — what it is, who it is for and what you built.]",
      technologies: ["React", "TypeScript"],
      image: "",
      caseStudyUrl: "",
      liveUrl: "",
      accent: "#E2B93B",
    },
    {
      title: "[PROJECT NAME 03]",
      description:
        "[PROJECT DESCRIPTION — what it is, who it is for and what you built.]",
      technologies: ["Node.js", "PostgreSQL"],
      image: "",
      caseStudyUrl: "",
      liveUrl: "",
      accent: "#7FA383",
    },
  ],

  // Chart values are PLACEHOLDERS (isPlaceholder shows a notice on the chart).
  // Replace with your own numbers and set isPlaceholder to false.
  chart: {
    title: "Skills chart",
    yLabel: "[METRIC]",
    xLabels: ["[P1]", "[P2]", "[P3]", "[P4]", "[P5]"],
    max: 100,
    isPlaceholder: true,
    series: [
      { label: "Frontend", color: "#E8E8E8", values: [20, 32, 45, 58, 70] },
      { label: "Backend", color: "#D9564A", values: [10, 18, 30, 38, 50] },
      { label: "Creative", color: "#E2B93B", values: [8, 22, 28, 52, 64] },
      { label: "Design", color: "#7FA383", values: [15, 20, 34, 40, 46] },
      { label: "DevOps", color: "#8E8E8E", values: [5, 12, 18, 26, 34] },
    ],
  },

  contact: {
    heading: "Let's build something together.",
    email: "priyanshutiwari.working@gmail.com",
    github: "https://github.com/PRIYANSHU4O4",
    linkedin: "in/priyanshu-tiwari-90b30a2a8",
    resume: "",
  },

  motion: {
    simRate: 0.014,
    wheelSensitivity: 0.000195,
    touchSensitivity: 0.00092,
  },
};
