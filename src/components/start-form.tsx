"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type InputHTMLAttributes } from "react";
import { callApi, toFailure } from "@/lib/client-api";
import { createInterviewSchema, createStudentSchema } from "@/lib/validation/schemas";
import { ErrorNotice, primaryButton } from "./ui";

const LEVELS = [
  { value: "BEGINNER", label: "Beginner", hint: "Definitions and everyday basics" },
  { value: "INTERMEDIATE", label: "Intermediate", hint: "Applying, comparing and debugging" },
  { value: "ADVANCED", label: "Advanced", hint: "Internals, design and performance" },
];

// Suggested roles, each with skills to suggest. Students can type others.
const ROLE_SKILLS: Record<string, string[]> = {
  "Backend Developer": ["Node.js", "Java", "Python", "SQL", "REST APIs", "Docker"],
  "Data Analyst": ["SQL", "Excel", "Python", "Power BI", "Tableau", "Statistics"],
  "Data Scientist": ["Python", "Machine Learning", "Statistics", "SQL", "Pandas", "Deep Learning"],
  "DevOps Engineer": ["Linux", "Docker", "Kubernetes", "AWS", "CI/CD", "Terraform"],
  "Frontend Developer": ["HTML", "CSS", "JavaScript", "TypeScript", "React", "Next.js"],
  "Full Stack Developer": ["JavaScript", "TypeScript", "React", "Node.js", "SQL", "Git"],
  "Java Developer": ["Java", "Spring Boot", "SQL", "Hibernate", "REST APIs", "JUnit"],
  "Mobile App Developer": ["Kotlin", "Swift", "Flutter", "React Native", "REST APIs", "Firebase"],
  "Python Developer": ["Python", "SQL", "Django", "Flask", "FastAPI", "Git"],
  "QA Engineer": ["Manual Testing", "Selenium", "Playwright", "API Testing", "SQL", "Java"],
};
const COMMON_SKILLS = ["Python", "Java", "JavaScript", "SQL", "Git", "Data Structures"];

function skillsForRole(role: string) {
  const name = role.trim().toLowerCase();
  const match = Object.keys(ROLE_SKILLS).find((known) => known.toLowerCase() === name);
  return match ? ROLE_SKILLS[match] : COMMON_SKILLS;
}

const splitSkills = (text: string) => text.split(",").map((s) => s.trim()).filter(Boolean);
const sameSkill = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

type Errors = Record<string, string>;

/** Keeps the first message for each field ("skills.0" belongs to "skills"). */
function groupErrors(details: { field: string; message: string }[]): Errors {
  const errors: Errors = {};
  for (const { field, message } of details) errors[field.split(".")[0]] ??= message;
  return errors;
}

export function StartForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<Errors>({});
  const [role, setRole] = useState("");
  const [skills, setSkills] = useState("");
  const [isPending, startTransition] = useTransition();

  /** Adds a suggested skill to the text box, or removes it if it is already there. */
  function toggleSkill(skill: string) {
    const current = splitSkills(skills);
    const others = current.filter((s) => !sameSkill(s, skill));
    setSkills((others.length < current.length ? others : [...current, skill]).join(", "));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;

    // The same rules run again on the server, which has the final say.
    const student = createStudentSchema.safeParse(values);
    const interview = createInterviewSchema.safeParse({
      ...values,
      skills: splitSkills(values.skills),
    });
    if (!student.success || !interview.success) {
      const issues = [...(student.error?.issues ?? []), ...(interview.error?.issues ?? [])];
      const found = groupErrors(
        issues.map((i) => ({ field: i.path.join("."), message: i.message })),
      );
      setErrors(found);
      const first = ["name", "email", "targetRole", "skills"].find((field) => found[field]);
      if (first) (form.elements.namedItem(first) as HTMLElement).focus();
      return;
    }

    setErrors({});
    startTransition(async () => {
      try {
        await callApi("/students", student.data);
        const { data } = await callApi<{ sessionId: string }>("/interviews", interview.data);
        router.push(`/interview/${data.sessionId}`);
      } catch (error) {
        const failure = toFailure(error);
        if (failure.code === "EMAIL_IN_USE") {
          setErrors({
            email: "This email was already used in another browser. Please use a different one.",
          });
        } else if (failure.details.length > 0) {
          setErrors(groupErrors(failure.details));
        } else {
          setErrors({ form: failure.message });
        }
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="grid gap-8">
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Name" name="name" autoComplete="name" error={errors.name} />
        <Field label="Email" name="email" type="email" autoComplete="email" error={errors.email} />
      </div>
      <Field
        label="Target job role"
        name="targetRole"
        list="roles"
        value={role}
        onChange={(event) => setRole(event.target.value)}
        hint="Pick a suggestion or type your own."
        error={errors.targetRole}
      />
      <datalist id="roles">
        {Object.keys(ROLE_SKILLS).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <div className="grid gap-4">
        <Field
          label="Your skills"
          name="skills"
          hint="Pick from the suggestions or type your own, separated by commas."
          value={skills}
          onChange={(event) => setSkills(event.target.value)}
          error={errors.skills}
        />
        <div role="group" aria-label="Suggested skills" className="flex flex-wrap gap-2">
          {skillsForRole(role).map((skill) => {
            const added = splitSkills(skills).some((s) => sameSkill(s, skill));
            return (
              <button
                key={skill}
                type="button"
                aria-pressed={added}
                onClick={() => toggleSkill(skill)}
                className="min-h-11 rounded-lg border border-muted px-4 transition-colors duration-150 hover:bg-mist aria-pressed:border-forest aria-pressed:bg-forest aria-pressed:text-white"
              >
                <span aria-hidden>{added ? "✓ " : "+ "}</span>
                {skill}
              </button>
            );
          })}
        </div>
      </div>

      <fieldset>
        <legend className="mb-3 font-semibold">Starting difficulty</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {LEVELS.map(({ value, label, hint }) => (
            <label
              key={value}
              className="grid cursor-pointer grid-cols-[auto_1fr] gap-x-3 rounded-lg border border-muted p-4 transition-colors duration-150 hover:bg-mist has-checked:border-forest has-checked:bg-mist has-checked:ring-1 has-checked:ring-forest"
            >
              <input
                type="radio"
                name="difficulty"
                value={value}
                defaultChecked={value === "BEGINNER"}
                className="mt-1 size-4 accent-forest"
              />
              <span className="font-semibold">{label}</span>
              <span className="col-start-2 text-muted">{hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {errors.form && <ErrorNotice>{errors.form}</ErrorNotice>}
      <button type="submit" className={`${primaryButton} sm:justify-self-start`} disabled={isPending}>
        {isPending ? "Setting up…" : "Start interview"}
      </button>
    </form>
  );
}

function Field({
  label,
  name,
  hint,
  error,
  ...input
}: { label: string; name: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="grid content-start gap-2">
      <label htmlFor={name} className="font-semibold">
        {label}
      </label>
      <input
        id={name}
        name={name}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? `${name}-note` : undefined}
        className="min-h-12 w-full rounded-lg border border-muted bg-white px-4 text-lg aria-invalid:border-danger aria-invalid:ring-1 aria-invalid:ring-danger"
        {...input}
      />
      {(error || hint) && (
        <p id={`${name}-note`} className={error ? "text-danger" : "text-muted"}>
          {error || hint}
        </p>
      )}
    </div>
  );
}
