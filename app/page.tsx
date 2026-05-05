'use client'

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  Activity,
  ArrowDown,
  ArrowRight,
  Bot,
  CheckCircle2,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { motion, useInView, useReducedMotion } from 'framer-motion'

import { Button } from '@/components/ui/button'

const fadeUp = {
  hidden: { opacity: 0, y: 28 },
  visible: { opacity: 1, y: 0 },
}

const stats = [
  { label: 'Varsity Clubs', value: 2 },
  { label: 'Teams Managed', value: 6 },
  { label: 'Active Players', value: 30 },
  { label: 'Attendance Records', value: 60 },
  { label: 'Club Announcements', value: 10 },
]

const featureSections = [
  {
    eyebrow: 'Admin command center',
    title: 'Control the full club operation.',
    body: 'Give admins one command center for teams, members, schedules, announcements, registration follow-up, and clean multi-club visibility.',
    image: '/landing/volleyball-court-detail.jpg',
    imageAlt: 'Volleyball court detail',
    points: ['Teams and users', 'Registrations', 'Sessions and announcements'],
  },
  {
    eyebrow: 'Coach workflow',
    title: 'Keep coaches focused on the court.',
    body: 'Coaches can track assigned teams, weekly sessions, attendance, and player follow-ups without digging through separate tools.',
    image: '/landing/volleyball-coach-training.jpg',
    imageAlt: 'Volleyball training detail',
    points: ['Assigned teams', 'Attendance tracking', 'Registration follow-up'],
    reverse: true,
  },
  {
    eyebrow: 'Player clarity',
    title: 'Give players a clear path to every session.',
    body: 'Players stay connected with schedules, RSVP, registration progress, announcements, and the updates that matter to their team.',
    image: '/landing/volleyball-match-action.jpg',
    imageAlt: 'Volleyball match action',
    points: ['Schedules', 'RSVP', 'Team updates'],
  },
]

const assistantPrompts = [
  'Show my assigned teams.',
  'What sessions do I have next week?',
  'Which players need registration follow-up?',
  'Who missed more than 2 sessions?',
]

const clubCards = [
  { name: 'AUB Varsity Team', teams: '3 teams', players: '15 players', coaches: '3 coaches' },
  { name: 'LAU Varsity Team', teams: '3 teams', players: '15 players', coaches: '3 coaches' },
]

export default function LandingPage() {
  return (
    <main className="min-h-screen overflow-hidden bg-blue-950 text-white">
      <LandingNav />
      <HeroSection />
      <StorySection />
      <StatsSection />
      <FeatureStory />
      <AssistantPreview />
      <MultiClubSection />
      <FinalCTA />
      <LandingFooter />
    </main>
  )
}

function LandingNav() {

  return (
    <nav className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-blue-950/65 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-[0_0_24px_rgba(59,130,246,0.42)]">
            <Activity className="h-5 w-5" />
          </span>
          <span className="text-sm font-semibold uppercase tracking-[0.24em] text-white">The Volley Way</span>
        </Link>
        <div className="hidden items-center gap-7 text-sm text-slate-300 md:flex">
          <a href="#platform" className="transition-colors hover:text-blue-200">
            {"Platform"}
          </a>
          <a href="#assistant" className="transition-colors hover:text-blue-200">
            {"Assistant"}
          </a>
          <a href="#clubs" className="transition-colors hover:text-blue-200">
            {"Clubs"}
          </a>
        </div>
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm" className="text-white hover:bg-white/10 hover:text-white">
            <Link href="/login">{"Login"}</Link>
          </Button>
          <Button asChild size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90">
            <Link href="/signup">{"Create Club"}</Link>
          </Button>
        </div>
      </div>
    </nav>
  )
}

function HeroSection() {

  return (
    <section className="relative flex min-h-screen items-center overflow-hidden">
      <video
        className="absolute inset-0 h-full w-full object-cover"
        src="/landing/hero-volleyball-action.mp4"
        autoPlay
        muted
        loop
        playsInline
        aria-hidden="true"
      />
      <div className="absolute inset-0 bg-blue-950/72" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_25%,rgba(59,130,246,0.34),transparent_32%),linear-gradient(90deg,rgba(23,37,84,0.95),rgba(30,64,175,0.34),rgba(23,37,84,0.88))]" />
      <div className="absolute bottom-0 left-0 right-0 h-40 bg-gradient-to-t from-blue-950 to-transparent" />

      <div className="relative z-10 mx-auto w-full max-w-7xl px-5 pt-28 sm:px-6 lg:px-8">
        <motion.div
          initial="hidden"
          animate="visible"
          transition={{ staggerChildren: 0.12 }}
          className="max-w-4xl"
        >
          <motion.p variants={fadeUp} className="mb-5 text-sm font-semibold uppercase tracking-[0.36em] text-blue-200">
            {"The Volley Way"}
          </motion.p>
          <motion.h1 variants={fadeUp} className="max-w-5xl text-5xl font-black tracking-normal text-white sm:text-7xl lg:text-8xl">
            {"Run your club like a championship team."}
          </motion.h1>
          <motion.p variants={fadeUp} className="mt-7 max-w-2xl text-lg leading-8 text-slate-200 sm:text-xl">
            {"Manage teams, sessions, attendance, registrations, announcements, and AI-powered club insights from one modern platform."}
          </motion.p>
          <motion.div variants={fadeUp} className="mt-9 flex flex-col gap-4 sm:flex-row">
            <Button asChild size="lg" className="group bg-primary px-7 text-primary-foreground shadow-[0_0_32px_rgba(59,130,246,0.34)] hover:bg-primary/90">
              <Link href="/login">
                {"Login"}
                <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="border-white/60 bg-white/12 px-7 text-white backdrop-blur hover:bg-white hover:text-primary">
              <Link href="/signup">{"Create Club"}</Link>
            </Button>
          </motion.div>
          <motion.p variants={fadeUp} className="mt-7 text-sm text-slate-300">
            {"Built for admins, coaches, and players."}
          </motion.p>
        </motion.div>
      </div>

      <motion.a
        href="#platform"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.8, duration: 0.4 }}
        className="absolute bottom-8 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-2 text-xs uppercase tracking-[0.28em] text-slate-300"
      >
        {"Scroll"}
        <ArrowDown className="h-4 w-4 animate-bounce text-blue-200" />
      </motion.a>
    </section>
  )
}

function StorySection() {
  return (
    <RevealSection id="platform" className="relative py-28 sm:py-36">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent" />
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:px-8">
        <div>
          <p className="mb-5 text-sm font-semibold uppercase tracking-[0.34em] text-blue-200">Platform promise</p>
          <h2 className="max-w-3xl text-4xl font-black tracking-normal text-white sm:text-6xl">
            From scattered messages and manual tracking to one connected volleyball club system.
          </h2>
        </div>
        <div className="grid gap-4">
          {[
            ['Before', 'Schedules live in chats, attendance sits in spreadsheets, and follow-up depends on memory.'],
            ['After', 'Every role sees the right club data, the right teams, and the right next action.'],
          ].map(([title, body]) => (
            <motion.div
              key={title}
              variants={fadeUp}
              whileHover={{ y: -4 }}
              className="rounded-lg border border-white/10 bg-white/[0.06] p-6 shadow-2xl shadow-black/30 backdrop-blur"
            >
              <p className="text-sm font-semibold uppercase tracking-[0.22em] text-blue-200">{title}</p>
              <p className="mt-3 text-lg leading-8 text-slate-200">{body}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </RevealSection>
  )
}

function StatsSection() {
  return (
    <RevealSection className="py-20">
      <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
        <div className="mb-9 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="mb-3 text-sm font-semibold uppercase tracking-[0.34em] text-blue-200">Demo workspace includes</p>
            <h2 className="text-3xl font-black text-white sm:text-5xl">Built to organize real club operations.</h2>
          </div>
          <p className="max-w-md text-sm leading-6 text-slate-400">
            These are demo workspace numbers used to show how the platform separates clubs, teams, and role-specific workflows.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {stats.map((stat) => (
            <motion.div
              key={stat.label}
              variants={fadeUp}
              whileHover={{ y: -6, boxShadow: '0 0 36px rgba(59,130,246,0.20)' }}
              className="rounded-lg border border-white/15 bg-white/[0.08] p-5 backdrop-blur"
            >
              <AnimatedCounter value={stat.value} />
              <p className="mt-2 text-sm text-slate-300">{stat.label}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </RevealSection>
  )
}

function FeatureStory() {
  return (
    <section className="py-20 sm:py-28">
      <div className="mx-auto max-w-7xl space-y-20 px-5 sm:px-6 lg:px-8">
        {featureSections.map((section) => (
          <RevealSection key={section.title} className="py-0">
            <div
              className={`grid items-center gap-8 lg:grid-cols-2 ${section.reverse ? 'lg:[&>div:first-child]:order-2' : ''}`}
            >
              <div>
                <p className="mb-4 text-sm font-semibold uppercase tracking-[0.32em] text-blue-200">{section.eyebrow}</p>
                <h2 className="text-4xl font-black text-white sm:text-5xl">{section.title}</h2>
                <p className="mt-5 text-lg leading-8 text-slate-300">{section.body}</p>
                <div className="mt-7 grid gap-3 sm:grid-cols-3">
                  {section.points.map((point) => (
                    <div key={point} className="rounded-md border border-white/10 bg-white/[0.06] px-4 py-3 text-sm text-slate-200">
                      <CheckCircle2 className="mb-2 h-4 w-4 text-blue-200" />
                      {point}
                    </div>
                  ))}
                </div>
              </div>
              <motion.div
                variants={fadeUp}
                whileHover={{ scale: 1.015 }}
                className="relative min-h-[24rem] overflow-hidden rounded-lg border border-white/10 bg-white/[0.04] shadow-2xl shadow-black/40"
              >
                <Image src={section.image} alt={section.imageAlt} fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-blue-950/85 via-blue-950/15 to-primary/15" />
              </motion.div>
            </div>
          </RevealSection>
        ))}
      </div>
    </section>
  )
}

function AssistantPreview() {
  return (
    <RevealSection id="assistant" className="py-24">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:px-8">
        <div>
          <p className="mb-4 text-sm font-semibold uppercase tracking-[0.32em] text-blue-200">AI assistant preview</p>
          <h2 className="text-4xl font-black text-white sm:text-5xl">Ask better questions. Get club-grounded answers.</h2>
          <p className="mt-5 text-lg leading-8 text-slate-300">
            The public preview is static, but the product experience is built around database-grounded club insights
            filtered by role and club access.
          </p>
        </div>
        <motion.div variants={fadeUp} className="rounded-lg border border-white/15 bg-blue-950/80 p-5 shadow-[0_0_60px_rgba(59,130,246,0.16)] backdrop-blur">
          <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <Bot className="h-5 w-5" />
              </span>
              <div>
                <p className="font-semibold text-white">Club assistant</p>
                <p className="text-xs text-blue-100">Product preview - database-grounded club insights</p>
              </div>
            </div>
            <Sparkles className="h-5 w-5 text-blue-200" />
          </div>
          <div className="space-y-3">
            {assistantPrompts.map((prompt, index) => (
              <motion.div
                key={prompt}
                initial={{ opacity: 0, x: 22 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, amount: 0.8 }}
                transition={{ delay: index * 0.08, duration: 0.28 }}
                className="ml-auto w-fit max-w-[92%] rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
              >
                {prompt}
              </motion.div>
            ))}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.8 }}
              transition={{ delay: 0.35, duration: 0.35 }}
              className="max-w-[92%] rounded-md border border-white/10 bg-white/[0.07] p-4 text-sm leading-6 text-slate-200"
            >
              According to your allowed club records, your assigned teams have upcoming sessions next week, two players
              need registration follow-up, and attendance follow-up is limited to the teams you coach.
            </motion.div>
          </div>
        </motion.div>
      </div>
    </RevealSection>
  )
}

function MultiClubSection() {
  return (
    <RevealSection id="clubs" className="py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
        <div className="mb-10 max-w-3xl">
          <p className="mb-4 text-sm font-semibold uppercase tracking-[0.32em] text-blue-200">Separate club workspaces</p>
          <h2 className="text-4xl font-black text-white sm:text-5xl">Built for clubs that need clean separation.</h2>
          <p className="mt-5 text-lg leading-8 text-slate-300">
            Each club keeps its own teams, players, sessions, registrations, and announcements separated.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          {clubCards.map((club) => (
            <motion.div
              key={club.name}
              variants={fadeUp}
              whileHover={{ y: -5 }}
              className="rounded-lg border border-white/10 bg-white/[0.06] p-6 backdrop-blur"
            >
              <div className="mb-8 flex items-center justify-between">
                <h3 className="text-2xl font-bold text-white">{club.name}</h3>
                <LockKeyhole className="h-5 w-5 text-blue-200" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {[club.teams, club.players, club.coaches].map((item) => (
                  <div key={item} className="rounded-md border border-white/15 bg-white/[0.08] p-4 text-sm text-slate-200">
                    {item}
                  </div>
                ))}
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </RevealSection>
  )
}

function FinalCTA() {

  return (
    <section className="relative min-h-[34rem] overflow-hidden py-28">
      <video
        className="absolute inset-0 h-full w-full object-cover"
        src="/landing/cta-volleyball-team.mp4"
        autoPlay
        muted
        loop
        playsInline
        aria-hidden="true"
      />
      <div className="absolute inset-0 bg-blue-950/80" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_30%,rgba(59,130,246,0.30),transparent_36%)]" />
      <RevealSection className="relative z-10 py-0">
        <div className="mx-auto max-w-4xl px-5 text-center sm:px-6 lg:px-8">
          <p className="mb-4 text-sm font-semibold uppercase tracking-[0.32em] text-blue-200">{"Ready"}</p>
          <h2 className="text-4xl font-black text-white sm:text-6xl">{"Ready to organize your club the modern way?"}</h2>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-slate-200">
            {"Bring your admins, coaches, and players into one connected volleyball workspace."}
          </p>
          <div className="mt-9 flex flex-col justify-center gap-4 sm:flex-row">
            <Button asChild size="lg" className="bg-primary px-7 text-primary-foreground hover:bg-primary/90">
              <Link href="/login">{"Login"}</Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="border-white/60 bg-white/12 px-7 text-white backdrop-blur hover:bg-white hover:text-primary">
              <Link href="/signup">{"Create Club"}</Link>
            </Button>
          </div>
        </div>
      </RevealSection>
    </section>
  )
}

function LandingFooter() {

  return (
    <footer className="border-t border-white/10 bg-blue-950 px-5 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 text-sm text-slate-400 md:flex-row md:items-center">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-5 w-5 text-blue-200" />
          <span>{"The Volley Way keeps club workflows organized by role and workspace."}</span>
        </div>
        <div className="flex gap-5">
          <Link href="/login" className="hover:text-blue-200">
            {"Login"}
          </Link>
          <Link href="/signup" className="hover:text-blue-200">
            {"Create Club"}
          </Link>
        </div>
      </div>
    </footer>
  )
}

function RevealSection({
  children,
  className,
  id,
}: {
  children: ReactNode
  className?: string
  id?: string
}) {
  const reducedMotion = useReducedMotion()
  return (
    <motion.section
      id={id}
      initial={reducedMotion ? false : 'hidden'}
      whileInView="visible"
      viewport={{ once: true, amount: 0.18 }}
      transition={{ staggerChildren: 0.08 }}
      className={className}
    >
      {children}
    </motion.section>
  )
}

function AnimatedCounter({ value }: { value: number }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.7 })
  const reducedMotion = useReducedMotion()
  const [display, setDisplay] = useState(reducedMotion ? value : 0)

  useEffect(() => {
    if (!inView || reducedMotion) {
      if (reducedMotion) setDisplay(value)
      return
    }

    let frame = 0
    const totalFrames = 32
    const timer = window.setInterval(() => {
      frame += 1
      const progress = Math.min(frame / totalFrames, 1)
      setDisplay(Math.round(value * progress))
      if (progress === 1) window.clearInterval(timer)
    }, 18)

    return () => window.clearInterval(timer)
  }, [inView, reducedMotion, value])

  return (
    <p ref={ref} className="text-4xl font-black text-white">
      {display}
    </p>
  )
}
