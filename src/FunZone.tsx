import { useCallback, useEffect, useRef, useState, type FormEvent, type TouchEvent, type PointerEvent, type ReactNode } from 'react'
import {
  ArrowLeft, ArrowRight, Award, Bot, Brain, Brush, Check, ChevronDown, CircleHelp, Clock3,
  Compass, Download, Eraser, Gamepad2, Grid2X2, Lightbulb, LoaderCircle, Palette,
  Pause, RotateCcw, Search, Send, Sparkles, Trophy, X, type LucideIcon,
} from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { useOrganisation } from './lib/organisation'
import './FunZone.css'

type ActivityId = 'word-search' | 'sudoku' | 'trivia' | 'memory' | '2048' | 'racer' | 'tic-tac-toe' | 'quote' | 'explore' | 'teasers' | 'creative' | 'learn' | 'ai'
type ActivityCard = { id: ActivityId; title: string; category: 'Games' | 'Discover' | 'Create'; description: string; icon: LucideIcon; color: string }
type Profile = { recent: ActivityId[]; best: Record<string, number>; completed: number; points: number; dailyDone: string; tic: { wins: number; losses: number; draws: number } }
const initialProfile: Profile = { recent: [], best: {}, completed: 0, points: 0, dailyDone: '', tic: { wins: 0, losses: 0, draws: 0 } }
const activities: ActivityCard[] = [
  { id: 'word-search', title: 'Word Search', category: 'Games', description: 'Find hidden words across a themed letter grid.', icon: Search, color: 'orange' },
  { id: 'sudoku', title: 'Sudoku', category: 'Games', description: 'A number puzzle for a quiet moment of focus.', icon: Grid2X2, color: 'blue' },
  { id: 'trivia', title: 'Trivia Challenge', category: 'Games', description: 'Test what you know, one question at a time.', icon: CircleHelp, color: 'purple' },
  { id: 'memory', title: 'Memory Match', category: 'Games', description: 'Flip cards and match every pair.', icon: Brain, color: 'green' },
  { id: '2048', title: '2048', category: 'Games', description: 'Combine tiles and aim for the 2048 tile.', icon: Gamepad2, color: 'orange' },
  { id: 'racer', title: 'Jungle Dash', category: 'Games', description: 'Run the jungle trail, jump and slide past obstacles, and collect gems.', icon: Gamepad2, color: 'green' },
  { id: 'tic-tac-toe', title: 'Tic-Tac-Toe', category: 'Games', description: 'Play a friend or challenge the computer.', icon: Sparkles, color: 'blue' },
  { id: 'quote', title: 'Quote of the Day', category: 'Discover', description: 'A small thought to take into your day.', icon: Lightbulb, color: 'purple' },
  { id: 'explore', title: 'Explore the World', category: 'Discover', description: 'A few fascinating places and ideas to explore.', icon: Compass, color: 'green' },
  { id: 'teasers', title: 'Brain Teasers', category: 'Discover', description: 'Riddles and puzzles with hints when you need them.', icon: Brain, color: 'orange' },
  { id: 'learn', title: 'Learn Something New', category: 'Discover', description: 'Short explainers on science, technology and innovation.', icon: Sparkles, color: 'blue' },
  { id: 'creative', title: 'Creative Corner', category: 'Create', description: 'Draw, doodle and save a little piece of art.', icon: Brush, color: 'purple' },
]

const dailyChallenges = [
  { title: 'Find five hidden words', activity: 'word-search' as const, detail: 'Complete a word search to earn 20 points.' },
  { title: 'Solve a Sudoku puzzle', activity: 'sudoku' as const, detail: 'Fill in the board and earn 20 points.' },
  { title: 'Answer five trivia questions', activity: 'trivia' as const, detail: 'Take the trivia challenge and earn 20 points.' },
  { title: 'Match every pair', activity: 'memory' as const, detail: 'Finish a memory board to earn 20 points.' },
  { title: 'Reach a 2048 tile', activity: '2048' as const, detail: 'Reach the target tile to earn 20 points.' },
  { title: 'Solve a brain teaser', activity: 'teasers' as const, detail: 'Reveal a solution to earn 20 points.' },
]
const difficultyLevels = ['Easy', 'Medium', 'Hard']
function nextDifficulty(level: string) {
  const index = difficultyLevels.indexOf(level)
  return difficultyLevels[(index + 1) % difficultyLevels.length]
}
function shuffleItems<T>(items: readonly T[]): T[] {
  const shuffled = [...items]
  for (let index = shuffled.length - 1; index > 0; index--) {
    const target = Math.floor(Math.random() * (index + 1))
    const item = shuffled[index]
    shuffled[index] = shuffled[target]
    shuffled[target] = item
  }
  return shuffled
}
function todayKey() { return new Date().toLocaleDateString('en-CA') }
function challengeForToday() {
  const day = todayKey()
  const index = [...day].reduce((sum, char) => sum + char.charCodeAt(0), 0) % dailyChallenges.length
  return dailyChallenges[index]
}
function readProfile(userId: string, organisationId: string, organisationSlug: string | undefined): Profile {
  try {
    const saved = localStorage.getItem(`organisation-fun:${organisationId}:${userId}`)
      ?? (organisationSlug === 'iac' ? localStorage.getItem(`iac-fun:${userId}`) : null)
    if (!saved) return initialProfile
    const value: unknown = JSON.parse(saved)
    if (typeof value !== 'object' || value === null) return initialProfile
    return { ...initialProfile, ...value as Partial<Profile>, tic: { ...initialProfile.tic, ...(value as Partial<Profile>).tic } }
  } catch {
    return initialProfile
  }
}

function FunZone({ user }: { user: User }) {
  const { activeOrganisation } = useOrganisation()
  const organisationId = activeOrganisation?.id ?? ''
  const [profile, setProfile] = useState(() => readProfile(user.id, organisationId, activeOrganisation?.slug))
  const [active, setActive] = useState<ActivityId | null>(null)
  const [filter, setFilter] = useState('All')
  const challenge = challengeForToday()
  const categories = ['All', 'Games', 'Discover', 'Create']
  const visible = activities.filter(item => filter === 'All' || item.category === filter)
  const completedToday = profile.dailyDone === todayKey()
  const finish = (points = 10) => {
    setProfile(current => {
      const dailyDone = active === challenge.activity ? todayKey() : current.dailyDone
      const earned = active === challenge.activity && current.dailyDone !== todayKey() ? 20 : points
      return {
        ...current,
        completed: current.completed + 1,
        points: current.points + earned,
        dailyDone,
        best: { ...current.best, [active ?? '']: Math.max(points, current.best[active ?? ''] ?? 0) },
      }
    })
  }
  const openActivity = (id: ActivityId) => {
    setProfile(current => ({ ...current, recent: [id, ...current.recent.filter(item => item !== id)].slice(0, 4) }))
    setActive(id)
  }
  useEffect(() => {
    try { localStorage.setItem(`organisation-fun:${organisationId}:${user.id}`, JSON.stringify(profile)) } catch { /* Local scores remain available for this visit. */ }
  }, [profile, user.id, organisationId])
  const surprise = () => {
    const choices = activities.filter(item => item.category === 'Games' || item.id === 'teasers' || item.id === 'explore' || item.id === 'learn')
    const choice = choices[Math.floor(Math.random() * choices.length)]
    openActivity(choice.id)
  }

  return <section className="fun-zone">
    <div className="page-heading fun-page-heading">
      <div><p className="eyebrow">YOUR BREAK, YOUR WAY</p><h1>Welcome to the Fun Zone!</h1><p className="fun-intro">Take a break, challenge your mind and discover something interesting.</p></div>
      <button className="fun-surprise" onClick={surprise}><Sparkles size={17}/> Surprise Me!</button>
    </div>
    <section className="daily-challenge">
      <div className="daily-art"><Sparkles size={30}/><span>DAILY<br/>CHALLENGE</span></div>
      <div className="daily-copy"><div className="fun-section-kicker">TODAY'S LITTLE CHALLENGE</div><h2>{challenge.title}</h2><p>{completedToday ? 'Completed today — nice work. Come back tomorrow for a fresh challenge.' : challenge.detail}</p><div className="daily-progress"><span className={completedToday ? 'progress-fill done' : 'progress-fill'}/></div><small>{completedToday ? 'Complete' : 'Ready when you are'}</small></div>
      <button className="daily-play" onClick={() => openActivity(challenge.activity)}>{completedToday ? 'Play again' : 'Take the challenge'}<ArrowRight size={16}/></button>
    </section>
    <div className="fun-section-heading"><div><p className="eyebrow">A LITTLE OF EVERYTHING</p><h2>Pick your next adventure</h2></div><div className="fun-categories">{categories.map(item => <button key={item} className={filter === item ? 'fun-category active' : 'fun-category'} onClick={() => setFilter(item)}>{item}</button>)}</div></div>
    <div className="fun-card-grid">{visible.map(item => {
      const Icon = item.icon
      return <button className="fun-card" key={item.id} onClick={() => openActivity(item.id)}><span className={`fun-card-icon ${item.color}`}><Icon size={21}/></span><span className="fun-card-copy"><strong>{item.title}</strong><small>{item.description}</small></span><ArrowRight className="fun-card-arrow" size={16}/></button>
    })}</div>
    <div className="fun-lower-grid">
      <section className="fun-panel recent-panel"><div className="fun-panel-heading"><div><p className="eyebrow">PICK UP WHERE YOU LEFT OFF</p><h2>Recently played</h2></div><Clock3 size={18}/></div>
        {profile.recent.length ? <div className="recent-fun-list">{profile.recent.map(id => {
          const item = activities.find(activity => activity.id === id)
          if (!item) return null
          const Icon = item.icon
          return <button key={id} onClick={() => openActivity(id)}><span className={`recent-fun-icon ${item.color}`}><Icon size={16}/></span><span><strong>{item.title}</strong><small>{item.category}</small></span><ArrowRight size={15}/></button>
        })}</div> : <div className="fun-empty"><Gamepad2 size={22}/><p>Your recent activities will show up here.</p><button onClick={surprise}>Try something now</button></div>}
      </section>
      <section className="fun-panel score-panel"><div className="fun-panel-heading"><div><p className="eyebrow">JUST FOR YOU</p><h2>Your progress</h2></div><Trophy size={18}/></div>
        <div className="score-summary"><div><strong>{profile.points}</strong><small>points earned</small></div><div><strong>{profile.completed}</strong><small>activities completed</small></div></div>
        <div className="badge-row"><span className={profile.completed > 0 ? 'fun-badge earned' : 'fun-badge'}><Award size={17}/><span><strong>First steps</strong><small>Complete an activity</small></span><Check size={14}/></span><span className={profile.completed >= 5 ? 'fun-badge earned' : 'fun-badge'}><Trophy size={17}/><span><strong>Curious mind</strong><small>Complete five activities</small></span><Check size={14}/></span></div>
      </section>
    </div>
    {active && <div className="fun-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setActive(null) }}><section className="fun-modal" role="dialog" aria-modal="true" aria-label={`${activities.find(item => item.id === active)?.title ?? 'Activity'} game`}><div className="fun-modal-header"><button className="fun-back-button" onClick={() => setActive(null)}><ArrowLeft size={16}/> Fun Zone</button><div className="fun-modal-title">{activities.find(item => item.id === active)?.title}</div><button className="fun-close" onClick={() => setActive(null)} aria-label="Exit activity"><X size={19}/></button></div>
      <div className="fun-modal-body">
        {active === 'word-search' && <WordSearch onComplete={finish}/>}
        {active === 'sudoku' && <Sudoku onComplete={finish}/>}
        {active === 'trivia' && <Trivia onComplete={finish}/>}
        {active === 'memory' && <Memory onComplete={finish}/>}
        {active === '2048' && <Game2048 onComplete={finish} best={profile.best['2048'] ?? 0} onBest={score => setProfile(current => ({ ...current, best: { ...current.best, '2048': Math.max(score, current.best['2048'] ?? 0) } }))}/>}
        {active === 'racer' && <JungleDash best={profile.best.racer ?? 0} onBest={score => setProfile(current => ({ ...current, best: { ...current.best, racer: Math.max(score, current.best.racer ?? 0) } }))} onComplete={finish}/>}
        {active === 'tic-tac-toe' && <TicTacToe profile={profile} onRecord={tic => setProfile(current => ({ ...current, tic }))} onComplete={finish}/>}
        {active === 'quote' && <QuoteActivity/>}
        {active === 'explore' && <ExploreActivity/>}
        {active === 'teasers' && <Teasers onComplete={finish}/>}
        {active === 'creative' && <CreativeCorner/>}
        {active === 'learn' && <LearnActivity/>}
        {active === 'ai' && <FunAssistant/>}
      </div>
    </section></div>}
  </section>
}

function GameHeading({ title, instructions, children }: { title: string; instructions: string; children?: ReactNode }) {
  return <div className="game-heading"><div><p className="eyebrow">HOW TO PLAY</p><strong className="game-heading-title">{title}</strong><p>{instructions}</p></div>{children}</div>
}
function CompleteBanner({ children }: { children: ReactNode }) { return <div className="game-complete"><Trophy size={18}/><span>{children}</span></div> }
function useStopwatch(running: boolean) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setSeconds(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [running])
  const display = `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
  return { seconds, display, reset: () => setSeconds(0) }
}

const wordThemes: Record<string, string[]> = {
  Technology: ['CODING', 'ROBOT', 'CLOUD', 'AI', 'DATA', 'PIXEL', 'NETWORK', 'CHIP', 'DIGITAL'],
  Robotics: ['ROBOT', 'SENSOR', 'MOTOR', 'LASER', 'CODING', 'DRONE', 'CIRCUIT', 'GEAR', 'MACHINE'],
  Ghana: ['ACCRA', 'KENTE', 'ADINKRA', 'COCOA', 'VOLTA', 'TAMALE', 'KUMASI', 'AFUA', 'GHANA'],
  'African Culture': ['KENTE', 'DANCE', 'DRUM', 'ADINKRA', 'STORY', 'MASK', 'WEAVE', 'CULTURE', 'MUSIC'],
  Science: ['ATOM', 'CELL', 'ENERGY', 'LIGHT', 'WATER', 'FORCE', 'SPACE', 'PLANT', 'SCIENCE'],
  'General Knowledge': ['OCEAN', 'MUSIC', 'BOOK', 'RIVER', 'PLANET', 'HISTORY', 'LANGUAGE', 'MAP', 'IDEA'],
}
function createWordGrid(theme: string, count: number) {
  const words = wordThemes[theme].slice(0, count)
  const size = 12
  const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => ''))
  const rows = shuffleItems(Array.from({ length: size }, (_, index) => index))
  words.forEach((word, index) => {
    const row = rows[index]
    const reverse = Math.random() < 0.5
    const start = Math.floor(Math.random() * (size - word.length + 1))
    for (let char = 0; char < word.length; char++) {
      const sourceIndex = reverse ? word.length - char - 1 : char
      grid[row][start + char] = word[sourceIndex]
    }
  })
  return { words, grid: grid.map(row => row.map(letter => letter || 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)])) }
}
function WordSearch({ onComplete }: { onComplete: (points?: number) => void }) {
  const [theme, setTheme] = useState('Technology')
  const [level, setLevel] = useState('Easy')
  const [puzzle, setPuzzle] = useState(() => createWordGrid('Technology', 5))
  const [selected, setSelected] = useState<number[]>([])
  const [found, setFound] = useState<string[]>([])
  const [foundCells, setFoundCells] = useState<number[]>([])
  const [started, setStarted] = useState(false)
  const [paused, setPaused] = useState(false)
  const timer = useStopwatch(started && found.length < puzzle.words.length && !paused)
  const reset = (nextTheme = theme, nextLevel = level) => {
    const count = nextLevel === 'Easy' ? 5 : nextLevel === 'Medium' ? 7 : 9
    setTheme(nextTheme); setLevel(nextLevel); setPuzzle(createWordGrid(nextTheme, count)); setSelected([]); setFound([]); setFoundCells([]); setStarted(false); setPaused(false); timer.reset()
  }
  const choose = (index: number) => {
    if (paused || found.length === puzzle.words.length) return
    const next = [...selected, index]
    const previous = selected[selected.length - 1]
    if (previous !== undefined) {
      const px = previous % 12, py = Math.floor(previous / 12), x = index % 12, y = Math.floor(index / 12)
      if (Math.max(Math.abs(px - x), Math.abs(py - y)) !== 1) next.splice(0, next.length - 1)
    }
    if (next.length > 1) {
      const text = next.map(cell => puzzle.grid[Math.floor(cell / 12)][cell % 12]).join('')
      const reverse = [...text].reverse().join('')
      const match = puzzle.words.find(word => (word === text || word === reverse) && !found.includes(word))
      if (match) { const result = [...found, match]; setFound(result); setFoundCells(current => [...current, ...next]); setSelected([]); setStarted(true); if (result.length === puzzle.words.length) onComplete(level === 'Hard' ? 20 : 15) ; return }
      if (!puzzle.words.some(word => word.startsWith(text) || word.endsWith(reverse))) { setSelected([index]); setStarted(true); return }
    }
    setSelected(next); setStarted(true)
  }
  return <div className="game-content"><GameHeading title="Word Search" instructions="Pick neighbouring letters in order to uncover a word. Found words are highlighted."><div className="game-selectors"><label>Theme<select value={theme} onChange={event => reset(event.target.value, level)}>{Object.keys(wordThemes).map(value => <option key={value}>{value}</option>)}</select></label><label>Level<select value={level} onChange={event => reset(theme, event.target.value)}>{['Easy', 'Medium', 'Hard'].map(value => <option key={value}>{value}</option>)}</select></label></div></GameHeading>
    <div className="word-game-layout"><div className={`word-grid ${paused ? 'is-paused' : ''}`} aria-label="Word search letter grid">{puzzle.grid.flatMap((row, y) => row.map((letter, x) => {
      const index = y * 12 + x
      return <button key={index} className={`${selected.includes(index) ? 'selected ' : ''}${foundCells.includes(index) ? 'found' : ''}`} onClick={() => choose(index)}>{letter}</button>
    }))}</div><aside className="word-sidebar"><div className="game-stat"><Clock3 size={16}/><span>Time</span><strong>{timer.display}</strong></div><h3>Words to find <small>{found.length}/{puzzle.words.length}</small></h3><div className="word-list">{puzzle.words.map(word => <span className={found.includes(word) ? 'word-found' : ''} key={word}>{found.includes(word) && <Check size={13}/>} {word}</span>)}</div>{found.length === puzzle.words.length && <><CompleteBanner>All words found in {timer.display}! Level {level} complete.</CompleteBanner><button className="primary" onClick={() => reset(theme, nextDifficulty(level))}>Next level: {nextDifficulty(level)}<ArrowRight size={14}/></button></>}<div className="game-controls"><button className="secondary" onClick={() => setPaused(!paused)}><Pause size={15}/>{paused ? 'Resume' : 'Pause'}</button><button className="secondary" onClick={() => reset()}><RotateCcw size={15}/>New grid</button></div></aside></div>
  </div>
}

const solvedSudoku = [
  [5,3,4,6,7,8,9,1,2],[6,7,2,1,9,5,3,4,8],[1,9,8,3,4,2,5,6,7],
  [8,5,9,7,6,1,4,2,3],[4,2,6,8,5,3,7,9,1],[7,1,3,9,2,4,8,5,6],
  [9,6,1,5,3,7,2,8,4],[2,8,7,4,1,9,6,3,5],[3,4,5,2,8,6,1,7,9],
]
function sudokuPuzzle(level: string) {
  const empties = level === 'Easy' ? 34 : level === 'Medium' ? 46 : 54
  const groupedIndexes = () => shuffleItems([0, 1, 2]).flatMap(group =>
    shuffleItems([0, 1, 2]).map(index => group * 3 + index),
  )
  const rows = groupedIndexes()
  const columns = groupedIndexes()
  const digits = shuffleItems([1, 2, 3, 4, 5, 6, 7, 8, 9])
  const solution = rows.map(row => columns.map(column => digits[solvedSudoku[row][column] - 1]))
  const blankCells = new Set(shuffleItems(Array.from({ length: 81 }, (_, index) => index)).slice(0, empties))
  const puzzle = solution.map((row, y) => row.map((value, x) => blankCells.has(y * 9 + x) ? 0 : value))
  return { puzzle, solution }
}
function Sudoku({ onComplete }: { onComplete: (points?: number) => void }) {
  const [level, setLevel] = useState('Easy')
  const [game, setGame] = useState(() => sudokuPuzzle('Easy'))
  const puzzle = game.puzzle
  const solution = game.solution
  const [board, setBoard] = useState(() => game.puzzle.map(row => [...row]))
  const [selectedNumber, setSelectedNumber] = useState(1)
  const [selectedCell, setSelectedCell] = useState<[number, number] | null>(null)
  const [paused, setPaused] = useState(false)
  const [completed, setCompleted] = useState(false)
  const timer = useStopwatch(!paused && !completed)
  const conflicts = (y: number, x: number) => {
    const value = board[y][x]
    if (!value) return false
    for (let i = 0; i < 9; i++) if ((i !== x && board[y][i] === value) || (i !== y && board[i][x] === value)) return true
    const by = Math.floor(y / 3) * 3, bx = Math.floor(x / 3) * 3
    for (let row = by; row < by + 3; row++) for (let col = bx; col < bx + 3; col++) if ((row !== y || col !== x) && board[row][col] === value) return true
    return false
  }
  const update = (next: number[][]) => {
    if (completed) return
    setBoard(next)
    if (next.every((row, y) => row.every((value, x) => value === solution[y][x]))) {
      setCompleted(true); onComplete(level === 'Hard' ? 20 : 15)
    }
  }
  const reset = (nextLevel = level) => { setLevel(nextLevel); const next = sudokuPuzzle(nextLevel); setGame(next); setBoard(next.puzzle.map(row => [...row])); setCompleted(false); setPaused(false); setSelectedCell(null); timer.reset() }
  return <div className="game-content"><GameHeading title="Sudoku" instructions="Fill every row, column and 3×3 box with 1–9. Select an empty cell and enter a number."><label className="inline-select">Difficulty<select value={level} onChange={event => reset(event.target.value)}>{['Easy', 'Medium', 'Hard'].map(value => <option key={value}>{value}</option>)}</select></label></GameHeading>
    <div className="sudoku-layout"><div className="sudoku-board" role="grid" aria-label="Sudoku board">{board.flatMap((row, y) => row.map((value, x) => <button key={`${y}-${x}`} role="gridcell" className={`sudoku-cell ${(x === 2 || x === 5 ? 'box-right ' : '')}${(y === 2 || y === 5 ? 'box-bottom ' : '')}${puzzle[y][x] ? 'given ' : ''}${selectedCell?.[0] === y && selectedCell?.[1] === x ? 'chosen ' : ''}${conflicts(y, x) || (value !== 0 && value !== solution[y][x]) ? 'incorrect' : ''}`} disabled={!!puzzle[y][x] || paused || completed} onClick={() => { setSelectedCell([y, x]); update(board.map((r, row) => r.map((cell, col) => row === y && col === x ? selectedNumber : cell))) }}>{value || ''}</button>))}</div>
      <aside className="sudoku-tools"><div className="game-stat"><Clock3 size={16}/><span>Time</span><strong>{timer.display}</strong></div><div className="number-pad">{[1,2,3,4,5,6,7,8,9].map(number => <button key={number} disabled={paused || completed} className={number === selectedNumber ? 'selected' : ''} onClick={() => { setSelectedNumber(number); if (selectedCell) update(board.map((row, y) => row.map((cell, x) => selectedCell[0] === y && selectedCell[1] === x ? number : cell))) }}>{number}</button>)}</div><button className="secondary" disabled={!selectedCell || paused || completed} onClick={() => { if (!selectedCell) return; update(board.map((row, y) => row.map((cell, x) => selectedCell[0] === y && selectedCell[1] === x ? 0 : cell))) }}><Eraser size={15}/>Erase selected cell</button><button className="secondary" disabled={paused || completed} onClick={() => { const y = board.findIndex(row => row.includes(0)); if (y < 0) return; const x = board[y].indexOf(0); setSelectedCell([y, x]); update(board.map((row, rowIndex) => row.map((cell, col) => rowIndex === y && col === x ? solution[y][x] : cell))) }}><Lightbulb size={15}/>Hint</button><button className="secondary" onClick={() => reset()}><RotateCcw size={15}/>Reset</button><button className="secondary" onClick={() => setPaused(!paused)}><Pause size={15}/>{paused ? 'Resume' : 'Pause'}</button>{completed && <><CompleteBanner>Puzzle solved in {timer.display}! Level {level} complete.</CompleteBanner><button className="primary" onClick={() => reset(nextDifficulty(level))}>Next level: {nextDifficulty(level)}<ArrowRight size={14}/></button></>}</aside></div>
  </div>
}

const triviaQuestions: Record<string, { question: string; options: string[]; answer: number; explanation: string }[]> = {
  Easy: [
    { question: 'Which planet is known as the Red Planet?', options: ['Venus', 'Mars', 'Jupiter', 'Mercury'], answer: 1, explanation: 'Iron-rich dust gives Mars its reddish appearance.' },
    { question: 'What is the capital city of Ghana?', options: ['Kumasi', 'Tamale', 'Accra', 'Cape Coast'], answer: 2, explanation: 'Accra is Ghana’s capital and largest city.' },
    { question: 'Which device is used to input text into a computer?', options: ['Monitor', 'Keyboard', 'Speaker', 'Projector'], answer: 1, explanation: 'A keyboard is a common text-input device.' },
    { question: 'How many sides does a hexagon have?', options: ['Five', 'Six', 'Seven', 'Eight'], answer: 1, explanation: 'The prefix “hex” means six.' },
    { question: 'Which gas do plants absorb during photosynthesis?', options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Helium'], answer: 2, explanation: 'Plants use carbon dioxide, water and light to make sugars.' },
  ],
  Medium: [
    { question: 'What does CPU stand for?', options: ['Central Processing Unit', 'Computer Power Utility', 'Core Program Upload', 'Central Print Unit'], answer: 0, explanation: 'The CPU executes instructions and coordinates computer operations.' },
    { question: 'Which Ghanaian symbol is widely associated with knowledge and lifelong learning?', options: ['Gye Nyame', 'Adinkrahene', 'Nea Onnim', 'Fawohodie'], answer: 2, explanation: 'Nea Onnim No Sua A, Ohu means “He who does not know can know from learning.”' },
    { question: 'What is the largest ocean on Earth?', options: ['Atlantic', 'Indian', 'Arctic', 'Pacific'], answer: 3, explanation: 'The Pacific Ocean is the largest and deepest ocean basin.' },
    { question: 'What is the primary purpose of a robot sensor?', options: ['Store energy', 'Gather information about its surroundings', 'Display code', 'Make a robot heavier'], answer: 1, explanation: 'Sensors provide measurements that help a robot respond to its environment.' },
    { question: 'Which scientist is associated with the laws of motion?', options: ['Isaac Newton', 'Louis Pasteur', 'Ada Lovelace', 'Dmitri Mendeleev'], answer: 0, explanation: 'Newton described three foundational laws of motion in his 1687 work.' },
  ],
  Hard: [
    { question: 'Which data structure follows the “first in, first out” principle?', options: ['Stack', 'Queue', 'Tree', 'Graph'], answer: 1, explanation: 'A queue removes items in the order they were added.' },
    { question: 'The ancient city of Timbuktu flourished in which historical West African empire?', options: ['Mali Empire', 'Aksumite Empire', 'Kingdom of Kongo', 'Benin Empire'], answer: 0, explanation: 'Timbuktu was a major intellectual and trading centre under the Mali Empire.' },
    { question: 'Which force keeps planets in orbit around the Sun?', options: ['Magnetism', 'Friction', 'Gravity', 'Buoyancy'], answer: 2, explanation: 'The Sun’s gravitational attraction continually bends planetary motion into orbits.' },
    { question: 'In machine learning, what does a model do during training?', options: ['Memorise only file names', 'Adjust parameters to reduce error on examples', 'Turn every input into an image', 'Replace its dataset'], answer: 1, explanation: 'Training algorithms update model parameters to improve performance against a defined objective.' },
    { question: 'Which quantity is conserved in an isolated system according to the first law of thermodynamics?', options: ['Energy', 'Temperature', 'Pressure', 'Volume'], answer: 0, explanation: 'Energy is conserved; it can change form or move between system and surroundings.' },
  ],
}
function Trivia({ onComplete }: { onComplete: (points?: number) => void }) {
  const [level, setLevel] = useState('Easy')
  const [timed, setTimed] = useState(false)
  const [questions, setQuestions] = useState(() => shuffleItems(triviaQuestions.Easy))
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [seconds, setSeconds] = useState(20)
  const [finished, setFinished] = useState(false)
  const finish = (finalScore: number) => { setFinished(true); onComplete(finalScore * 4 + 5) }
  useEffect(() => {
    if (!timed || answer !== null || finished) return
    const timer = window.setInterval(() => setSeconds(current => {
      if (current <= 1) { window.clearInterval(timer); setAnswer(-1); return 0 }
      return current - 1
    }), 1000)
    return () => window.clearInterval(timer)
  }, [timed, answer, finished, index])
  const next = () => {
    if (index + 1 >= questions.length) { finish(score); return }
    setIndex(value => value + 1); setAnswer(null); setSeconds(20)
  }
  const restart = (nextLevel = level, nextTimed = timed) => { const chosen = shuffleItems(triviaQuestions[nextLevel]); setQuestions(chosen); setLevel(nextLevel); setTimed(nextTimed); setIndex(0); setAnswer(null); setScore(0); setSeconds(20); setFinished(false) }
  const current = questions[index]
  return <div className="game-content trivia-content"><GameHeading title="Trivia Challenge" instructions="Choose an answer to see instant feedback and a short explanation."><div className="game-selectors"><label>Difficulty<select value={level} onChange={event => restart(event.target.value)}>{['Easy', 'Medium', 'Hard'].map(value => <option key={value}>{value}</option>)}</select></label><label className="toggle-label"><input type="checkbox" checked={timed} onChange={event => restart(level, event.target.checked)}/>Timed</label></div></GameHeading>
    {finished ? <div className="trivia-result"><Trophy size={34}/><h2>Challenge complete!</h2><p>You scored <strong>{score} out of {questions.length}</strong> on {level}. {score === questions.length ? 'Outstanding — a perfect round!' : score >= 3 ? 'Great work. Keep that curiosity going.' : 'Good practice — you learned something new.'}</p><div className="trivia-result-actions"><button className="primary" onClick={() => restart(nextDifficulty(level))}>Next level: {nextDifficulty(level)}<ArrowRight size={15}/></button><button className="secondary" onClick={() => restart()}><RotateCcw size={15}/>Replay {level}</button></div></div> : <div className="trivia-card"><div className="trivia-progress"><span>{level.toUpperCase()} · QUESTION {index + 1} OF {questions.length}</span><span>{timed && <><Clock3 size={14}/> {seconds}s</>} &nbsp; Score: {score}</span></div><div className="trivia-meter"><span style={{ width: `${(index / questions.length) * 100}%` }}/></div><h2>{current.question}</h2><div className="trivia-options">{current.options.map((option, i) => <button key={option} disabled={answer !== null} className={answer === i ? i === current.answer ? 'correct' : 'wrong' : answer !== null && i === current.answer ? 'correct' : ''} onClick={() => { setAnswer(i); if (i === current.answer) setScore(value => value + 1) }}>{option}{answer !== null && i === current.answer && <Check size={16}/>}</button>)}</div>{answer !== null && <div className={answer === current.answer ? 'trivia-feedback good' : 'trivia-feedback'}><strong>{answer === current.answer ? 'Correct!' : answer === -1 ? 'Time’s up!' : `Not quite — the answer is ${current.options[current.answer]}.`}</strong><p>{current.explanation}</p><button className="primary" onClick={next}>{index + 1 === questions.length ? 'See results' : 'Next question'}<ArrowRight size={15}/></button></div>}</div>}
  </div>
}

const memoryFaces = ['🌍','🤖','🌱','🔭','💡','🧩','📚','🌟','🎨','⚙️','🧠','🪐']
function Memory({ onComplete }: { onComplete: (points?: number) => void }) {
  const mismatchTimer = useRef<number | null>(null)
  const [size, setSize] = useState('4 × 4')
  const [cards, setCards] = useState<string[]>(() => {
    const faces = memoryFaces.slice(0, 8)
    return shuffleItems([...faces, ...faces])
  })
  const [flipped, setFlipped] = useState<number[]>([])
  const [matched, setMatched] = useState<number[]>([])
  const [moves, setMoves] = useState(0)
  const [paused, setPaused] = useState(false)
  const timer = useStopwatch(!paused && matched.length < cards.length && cards.length > 0)
  const start = (nextSize = size) => {
    if (mismatchTimer.current !== null) {
      window.clearTimeout(mismatchTimer.current)
      mismatchTimer.current = null
    }
    const pairs = nextSize === '3 × 4' ? 6 : nextSize === '4 × 4' ? 8 : 12
    const deck = shuffleItems([...memoryFaces.slice(0, pairs), ...memoryFaces.slice(0, pairs)])
    setSize(nextSize); setCards(deck); setFlipped([]); setMatched([]); setMoves(0); setPaused(false); timer.reset()
  }
  const flip = (index: number) => {
    if (paused || flipped.length === 2 || flipped.includes(index) || matched.includes(index)) return
    const next = [...flipped, index]; setFlipped(next)
    if (next.length === 2) {
      setMoves(value => value + 1)
      if (cards[next[0]] === cards[next[1]]) {
        const result = [...matched, ...next]; setMatched(result); setFlipped([])
        if (result.length === cards.length) onComplete(15)
      } else mismatchTimer.current = window.setTimeout(() => { setFlipped([]); mismatchTimer.current = null }, 750)
    }
  }
  const nextSize = size === '3 × 4' ? '4 × 4' : size === '4 × 4' ? '4 × 6' : '3 × 4'
  useEffect(() => () => {
    if (mismatchTimer.current !== null) window.clearTimeout(mismatchTimer.current)
  }, [])
  return <div className="game-content"><GameHeading title="Memory Match" instructions="Flip two cards at a time. Find every matching pair in as few moves as you can."><label className="inline-select">Board<select value={size} onChange={event => start(event.target.value)}>{['3 × 4', '4 × 4', '4 × 6'].map(value => <option key={value}>{value}</option>)}</select></label></GameHeading><div className="memory-layout">  <div className={`memory-board cols-${size === '3 × 4' ? 4 : size === '4 × 4' ? 4 : 6} ${paused ? 'is-paused' : ''}`}>{cards.map((face, index) => <button aria-label={`Card ${index + 1}${matched.includes(index) ? ', matched' : flipped.includes(index) ? `, ${face}` : ', hidden'}`} key={index} className={`memory-card ${flipped.includes(index) || matched.includes(index) ? 'flipped' : ''} ${matched.includes(index) ? 'matched' : ''}`} onClick={() => flip(index)}><span>{flipped.includes(index) || matched.includes(index) ? face : '?'}</span></button>)}</div><aside className="memory-stats"><div className="game-stat"><Clock3 size={16}/><span>Time</span><strong>{timer.display}</strong></div><div className="game-stat"><Sparkles size={16}/><span>Moves</span><strong>{moves}</strong></div>{matched.length === cards.length && cards.length > 0 && <><CompleteBanner>Board cleared! Level {size} complete.</CompleteBanner><button className="primary" onClick={() => start(nextSize)}>Next level: {nextSize}<ArrowRight size={14}/></button></>}<button className="secondary" onClick={() => start()}><RotateCcw size={15}/>New game</button><button className="secondary" onClick={() => setPaused(!paused)}><Pause size={15}/>{paused ? 'Resume' : 'Pause'}</button></aside></div></div>
}

type Tile = number
type Board2048 = Tile[][]
function empty2048(): Board2048 { return Array.from({ length: 4 }, () => [0,0,0,0]) }
function spawn2048(board: Board2048): Board2048 {
  const empty = board.flatMap((row, y) => row.flatMap((value, x) => value === 0 ? [[y, x]] : []))
  if (!empty.length) return board
  const [y, x] = empty[Math.floor(Math.random() * empty.length)]
  const next = board.map(row => [...row]); next[y][x] = Math.random() < .9 ? 2 : 4
  return next
}
function move2048(board: Board2048, direction: 'left' | 'right' | 'up' | 'down') {
  const next = empty2048(); let gained = 0
  for (let line = 0; line < 4; line++) {
    const coords = Array.from({ length: 4 }, (_, i) => direction === 'left' ? [line, i] : direction === 'right' ? [line, 3-i] : direction === 'up' ? [i, line] : [3-i, line])
    const values = coords.map(([y,x]) => board[y][x]).filter(Boolean)
    const merged: number[] = []
    for (let i = 0; i < values.length; i++) {
      if (values[i] === values[i + 1]) { merged.push(values[i] * 2); gained += values[i] * 2; i++ } else merged.push(values[i])
    }
    coords.forEach(([y,x], i) => { next[y][x] = merged[i] ?? 0 })
  }
  return { board: next, gained }
}
function Game2048({ onComplete, best, onBest }: { onComplete: (points?: number) => void; best: number; onBest: (score: number) => void }) {
  const [board, setBoard] = useState<Board2048>(() => spawn2048(spawn2048(empty2048())))
  const [score, setScore] = useState(0)
  const [won, setWon] = useState(false)
  const [lost, setLost] = useState(false)
  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null)
  const move = (direction: 'left' | 'right' | 'up' | 'down') => {
    if (lost) return
    const result = move2048(board, direction)
    if (result.board.every((row, y) => row.every((value, x) => value === board[y][x]))) return
    const next = spawn2048(result.board); const nextScore = score + result.gained
    setBoard(next); setScore(nextScore); onBest(nextScore)
    if (!won && next.some(row => row.includes(2048))) { setWon(true); onComplete(20) }
    const noMoves = next.every((row, y) => row.every((value, x) => value !== 0 && (x === 3 || value !== row[x+1]) && (y === 3 || value !== next[y+1][x])))
    setLost(noMoves)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const keys: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }
      const direction = keys[event.key]
      if (direction) { event.preventDefault(); move(direction) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const restart = () => { setBoard(spawn2048(spawn2048(empty2048()))); setScore(0); setWon(false); setLost(false) }
  return <div className="game-content"><GameHeading title="2048" instructions="Use arrow keys or swipe the board. Matching tiles merge; reach 2048!"><div className="game-controls"><button className="secondary" onClick={restart}><RotateCcw size={15}/>New game</button></div></GameHeading><div className="game2048-layout"><div className="game2048-board" onTouchStart={event => setTouchStart({ x: event.touches[0].clientX, y: event.touches[0].clientY })} onTouchEnd={event => { if (!touchStart) return; const dx = event.changedTouches[0].clientX - touchStart.x, dy = event.changedTouches[0].clientY - touchStart.y; if (Math.max(Math.abs(dx), Math.abs(dy)) > 25) move(Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up'); setTouchStart(null) }} aria-label="2048 board">{board.flatMap((row,y) => row.map((value,x) => <span key={`${y}-${x}`} className={`tile2048 tile-${value || 'empty'}`}>{value || ''}</span>))}{(won || lost) && <div className="game2048-overlay"><strong>{won ? 'You made 2048!' : 'No more moves'}</strong><button className="primary" onClick={restart}>Play again</button></div>}</div><aside className="game2048-side"><div><span>Score</span><strong>{score}</strong></div><div><span>Best</span><strong>{Math.max(best, score)}</strong></div><p>Combine equal numbers to make bigger tiles.</p><div className="arrow-pad"><button onClick={() => move('up')} aria-label="Move up"><ChevronDown size={18} className="arrow-up"/></button><div><button onClick={() => move('left')} aria-label="Move left"><ArrowLeft size={18}/></button><button onClick={() => move('down')} aria-label="Move down"><ChevronDown size={18}/></button><button onClick={() => move('right')} aria-label="Move right"><ArrowRight size={18}/></button></div></div></aside></div></div>
}

type TrailObject = { id: number; lane: number; row: number; type: 'rock' | 'log' | 'branch' | 'gap' | 'gem' }
type RunnerState = {
  status: 'ready' | 'running' | 'crashed'
  lane: number
  action: 'running' | 'jumping' | 'sliding'
  actionTicks: number
  objects: TrailObject[]
  distance: number
  gems: number
  tick: number
}
type RunnerControl = 'left' | 'right' | 'jump' | 'slide'
const runnerStart: RunnerState = { status: 'ready', lane: 1, action: 'running', actionTicks: 0, objects: [], distance: 0, gems: 0, tick: 0 }
const runnerRows = 8
const runnerPlayerRow = runnerRows - 1

function JungleDash({ best, onBest, onComplete }: { best: number; onBest: (score: number) => void; onComplete: (points?: number) => void }) {
  const [runner, setRunner] = useState<RunnerState>(runnerStart)
  const rewarded = useRef(false)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const score = runner.distance + runner.gems * 50
  const speed = Math.max(300, 620 - Math.floor(runner.distance / 100) * 9)

  const handleControl = useCallback((control: RunnerControl) => {
    setRunner(current => {
      if (current.status !== 'running') return current
      if (control === 'left' || control === 'right') {
        return { ...current, lane: Math.max(0, Math.min(2, current.lane + (control === 'left' ? -1 : 1))) }
      }
      return { ...current, action: control === 'jump' ? 'jumping' : 'sliding', actionTicks: 2 }
    })
  }, [])

  useEffect(() => {
    if (runner.status !== 'running') return
    const timer = window.setInterval(() => {
      setRunner(current => {
        if (current.status !== 'running') return current
        const moved = current.objects
          .map(item => ({ ...item, row: item.row + 1 }))
          .filter(item => item.row < runnerRows)
        const collision = moved.some(item => {
          if (item.row !== runnerPlayerRow || item.lane !== current.lane || item.type === 'gem') return false
          if (item.type === 'rock') return true
          if (item.type === 'log' || item.type === 'gap') return current.action !== 'jumping'
          return current.action !== 'sliding'
        })
        const collected = moved.filter(item => item.type === 'gem' && item.row === runnerPlayerRow && item.lane === current.lane).length
        const tick = current.tick + 1
        const chance = Math.min(0.28 + tick * 0.006, 0.62)
        const spawnRoll = Math.random()
        if (spawnRoll < chance) {
          const obstacleTypes: TrailObject['type'][] = ['rock', 'log', 'branch', 'gap']
          moved.push({
            id: tick,
            lane: Math.floor(Math.random() * 3),
            row: 0,
            type: obstacleTypes[Math.floor(Math.random() * obstacleTypes.length)],
          })
        } else if (spawnRoll < chance + 0.18) {
          moved.push({ id: tick, lane: Math.floor(Math.random() * 3), row: 0, type: 'gem' })
        }
        const actionTicks = Math.max(0, current.actionTicks - 1)
        return {
          ...current,
          status: collision ? 'crashed' : 'running',
          action: actionTicks === 0 ? 'running' : current.action,
          actionTicks,
          objects: moved,
          distance: current.distance + 10,
          gems: current.gems + collected,
          tick,
        }
      })
    }, speed)
    return () => window.clearInterval(timer)
  }, [runner.status, speed])

  useEffect(() => {
    if (runner.status !== 'crashed' || rewarded.current) return
    rewarded.current = true
    onBest(score)
    onComplete(Math.max(10, Math.floor(score / 5)))
  }, [runner.status, score, onBest, onComplete])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const controls: Record<string, RunnerControl> = {
        ArrowLeft: 'left', a: 'left', A: 'left',
        ArrowRight: 'right', d: 'right', D: 'right',
        ArrowUp: 'jump', w: 'jump', W: 'jump', ' ': 'jump',
        ArrowDown: 'slide', s: 'slide', S: 'slide',
      }
      const control = controls[event.key]
      if (!control) return
      event.preventDefault()
      handleControl(control)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleControl])

  const start = () => {
    rewarded.current = false
    setRunner({ ...runnerStart, status: 'running' })
  }
  const finishSwipe = (event: TouchEvent<HTMLDivElement>) => {
    const origin = touchStart.current
    touchStart.current = null
    if (!origin) return
    const dx = event.changedTouches[0].clientX - origin.x
    const dy = event.changedTouches[0].clientY - origin.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return
    if (Math.abs(dx) > Math.abs(dy)) handleControl(dx > 0 ? 'right' : 'left')
    else handleControl(dy > 0 ? 'slide' : 'jump')
  }

  return <div className="game-content runner-content">
    <GameHeading title="Jungle Dash" instructions="Switch lanes to avoid rocks. Jump over logs and gaps, slide beneath low branches, and collect gems. Use arrow keys, WASD, or swipe."/>
    <div className="runner-stats" aria-live="polite">
      <div><span>Distance</span><strong>{runner.distance} m</strong></div>
      <div><span>Gems</span><strong>💎 {runner.gems}</strong></div>
      <div><span>Best score</span><strong>{Math.max(best, score)}</strong></div>
    </div>
    <div className={`runner-track ${runner.status === 'crashed' ? 'crashed' : ''}`} role="grid" aria-label="Jungle running trail"
      onTouchStart={event => { touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY } }}
      onTouchEnd={finishSwipe}>
      {Array.from({ length: runnerRows }, (_, row) => Array.from({ length: 3 }, (_, lane) => {
        const item = runner.objects.find(object => object.row === row && object.lane === lane)
        const isPlayer = row === runnerPlayerRow && lane === runner.lane
        const playerIcon = runner.action === 'jumping' ? '🦘' : runner.action === 'sliding' ? '🧎' : '🏃'
        const obstacleIcon = item?.type === 'rock' ? '🪨' : item?.type === 'log' ? '🪵' : item?.type === 'branch' ? '🌿' : item?.type === 'gap' ? '🕳️' : null
        return <div className={`runner-cell lane-${lane}`} role="gridcell" key={`${row}-${lane}`}>
          {isPlayer ? <span className={`runner-player ${runner.action}`} aria-label={runner.action === 'running' ? 'Runner' : runner.action}>{runner.status === 'crashed' ? '💥' : playerIcon}</span>
            : item?.type === 'gem' ? <span className="runner-gem" aria-label="Gem">💎</span>
              : obstacleIcon ? <span className={`runner-obstacle ${item?.type}`} aria-label={item?.type}>{obstacleIcon}</span> : null}
        </div>
      }))}
      {runner.status !== 'running' && <div className="runner-overlay">
        <strong>{runner.status === 'crashed' ? 'Trail ended!' : 'Ready to run?'}</strong>
        <span>{runner.status === 'crashed' ? `You ran ${runner.distance} m and collected ${runner.gems} gems.` : 'Get ready to dash through the jungle!'}</span>
        <button className="primary" onClick={start}>{runner.status === 'crashed' ? 'Run again' : 'Start running'}<ArrowRight size={15}/></button>
      </div>}
    </div>
    <div className="runner-controls">
      <button className="secondary" onClick={() => handleControl('left')} disabled={runner.status !== 'running'} aria-label="Move left"><ArrowLeft size={17}/>Left</button>
      <button className="secondary" onClick={() => handleControl('jump')} disabled={runner.status !== 'running'} aria-label="Jump">Jump</button>
      <span>{runner.action === 'running' ? 'Time your moves!' : runner.action === 'jumping' ? 'Jump!' : 'Sliding!'}</span>
      <button className="secondary" onClick={() => handleControl('slide')} disabled={runner.status !== 'running'} aria-label="Slide">Slide</button>
      <button className="secondary" onClick={() => handleControl('right')} disabled={runner.status !== 'running'} aria-label="Move right">Right<ArrowRight size={17}/></button>
    </div>
  </div>
}

type Mark = 'X' | 'O' | null
function winningMark(board: Mark[]): Mark {
  for (const [a,b,c] of [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]) if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a]
  return null
}
function minimax(board: Mark[], turn: Mark, depth: number): number {
  const winner = winningMark(board)
  if (winner === 'O') return 10 - depth
  if (winner === 'X') return depth - 10
  const available = board.map((value, index) => value === null ? index : -1).filter(index => index >= 0)
  if (!available.length) return 0
  const scores = available.map(index => { const next = [...board]; next[index] = turn; return minimax(next, turn === 'O' ? 'X' : 'O', depth + 1) })
  return turn === 'O' ? Math.max(...scores) : Math.min(...scores)
}
  const teasers = [
    { title: 'The river crossing', text: 'A farmer must cross a river with a fox, a chicken and a sack of grain. The boat carries the farmer and only one of the three. If left together, the fox eats the chicken, and the chicken eats the grain. How can all three cross safely?', hint: 'The chicken is the one that needs the most supervision.', answer: 'Take the chicken across first. Return alone, take the fox across, bring the chicken back, take the grain across, return alone, then take the chicken across.' },
    { title: 'The two ropes', text: 'You have two ropes. Each takes exactly one hour to burn, but they burn unevenly. How can you measure 45 minutes?', hint: 'Light more than one end at a time.', answer: 'Light rope A at both ends and rope B at one end. Rope A finishes in 30 minutes. Then light the other end of rope B; its remaining length burns in 15 minutes. Total: 45 minutes.' },
    { title: 'The number pattern', text: 'What number comes next? 1, 1, 2, 3, 5, 8, …', hint: 'Each number depends on the two before it.', answer: '13. The Fibonacci sequence adds the two previous numbers to get the next.' },
  ]
  function Teasers({ onComplete }: { onComplete: (points?: number) => void }) {
    const [index, setIndex] = useState(0)
    const [hint, setHint] = useState(false)
    const [answer, setAnswer] = useState(false)
    const item = teasers[index]
    return <div className="activity-content"><div className="activity-kicker"><Brain size={18}/> BRAIN TEASERS</div><h2>{item.title}</h2><p className="activity-lead">{item.text}</p><div className="teaser-actions"><button className="secondary" onClick={() => setHint(true)}><Lightbulb size={15}/>Reveal a hint</button><button className="primary" onClick={() => { if (!answer) onComplete(10); setAnswer(true) }}>Show the answer</button><button className="secondary" onClick={() => { setIndex((index + 1) % teasers.length); setHint(false); setAnswer(false) }}><ArrowRight size={15}/>Another puzzle</button></div>{hint && <div className="teaser-reveal hint"><strong>A little hint</strong><p>{item.hint}</p></div>}{answer && <div className="teaser-reveal"><strong>Solution</strong><p>{item.answer}</p></div>}</div>
  }

  const quotes = [
      { text: 'Education is the most powerful weapon which you can use to change the world.', author: 'Nelson Mandela', source: 'Nelson Mandela Foundation', url: 'https://www.nelsonmandela.org/' },
      { text: 'The only thing we have to fear is fear itself.', author: 'Franklin D. Roosevelt', source: 'First Inaugural Address, March 4, 1933' },
  ]
  const quoteOfDay = quotes[Math.floor(Date.now() / 86400000) % quotes.length]
  function QuoteActivity() {
    const quote = quoteOfDay
    return <div className="quote-feature"><div className="quote-mark">“</div><p>{quote.text}</p><strong>{quote.author}</strong>{'url' in quote ? <a href={quote.url} target="_blank" rel="noreferrer">{quote.source} <ArrowRight size={12}/></a> : <small>{quote.source}</small>}<div className="quote-footer"><Lightbulb size={15}/> A thought to carry with you</div></div>
  }

  const explorations = [
    { title: 'Kakum National Park', place: 'Ghana · Nature', text: 'A protected rainforest in Ghana’s Central Region, known for its canopy walkway above the forest floor.', tag: 'Forest canopy' },
    { title: 'Timbuktu manuscripts', place: 'Mali · History', text: 'For centuries, scholars in Timbuktu produced and collected manuscripts spanning subjects such as law, astronomy and medicine.', tag: 'Living scholarship' },
    { title: 'The World Wide Web', place: 'Switzerland · Invention', text: 'Tim Berners-Lee proposed the World Wide Web while working at CERN in 1989. The first website went online in 1991.', tag: 'A connected world' },
    { title: 'Great Zimbabwe', place: 'Zimbabwe · Heritage', text: 'This medieval stone city is recognised for its impressive dry-stone architecture and role in regional trade.', tag: 'Stone architecture' },
  ]
  function ExploreActivity() {
    return <div className="activity-content"><div className="activity-kicker"><Compass size={18}/> EXPLORE THE WORLD</div><h2>Small windows into our big world</h2><p className="activity-lead">A few interesting stops. Open the linked sources to dig deeper.</p><div className="explore-grid">{explorations.map((item, index) => <article key={item.title} className={`explore-card explore-tone-${index}`}><div className="explore-art"><span>{['🌿','📜','🌐','🏛️'][index]}</span><small>{item.tag}</small></div><div className="explore-copy"><small>{item.place}</small><h3>{item.title}</h3><p>{item.text}</p><a href={['https://whc.unesco.org/en/tentativelists/1391/','https://whc.unesco.org/en/list/119/','https://www.w3.org/History.html','https://whc.unesco.org/en/list/364/'][index]} target="_blank" rel="noreferrer">Explore source <ArrowRight size={13}/></a></div></article>)}</div></div>
  }

  function LearnActivity() {
    const topics = [
      { title: 'How do robots sense the world?', category: 'ROBOTICS', icon: '🤖', text: 'A robot uses sensors—such as cameras, distance sensors or touch sensors—to measure its surroundings. Its controller combines those readings with programmed goals to choose an action. This loop of sensing, deciding and acting is a core idea in robotics.' },
      { title: 'What is machine learning?', category: 'ARTIFICIAL INTELLIGENCE', icon: '🧠', text: 'Machine learning is a way of building computer systems that improve at a task by finding patterns in examples. A model is trained against data and an objective; its predictions still need testing for errors, bias and real-world usefulness.' },
      { title: 'How do we explore Mars?', category: 'SPACE', icon: '🔭', text: 'Robotic orbiters map Mars from above, landers study a fixed location, and rovers travel across the surface. They send results to Earth through radio links, often relayed by spacecraft orbiting the planet.' },
      { title: 'African innovation: M-Pesa', category: 'INNOVATION', icon: '📱', text: 'Launched in Kenya in 2007, M-Pesa made it possible to send and store money using basic mobile phones. It became one of the best-known examples of mobile money services developed for everyday financial access.' },
    ]
    const [selected, setSelected] = useState(0)
    const topic = topics[selected]
    return <div className="activity-content"><div className="activity-kicker"><Sparkles size={18}/> LEARN SOMETHING NEW</div><h2>Curiosity, in a few minutes</h2><div className="learn-layout"><nav className="learn-topic-list">{topics.map((item, index) => <button key={item.title} className={index === selected ? 'active' : ''} onClick={() => setSelected(index)}><span>{item.icon}</span><span><small>{item.category}</small><strong>{item.title}</strong></span><ArrowRight size={14}/></button>)}</nav><article className="learn-article"><span className="learn-illustration">{topic.icon}</span><p className="eyebrow">{topic.category}</p><h3>{topic.title}</h3><p>{topic.text}</p></article></div></div>
  }

  function CreativeCorner() {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const [color, setColor] = useState('#d97732')
    const [size, setSize] = useState(5)
    const [erase, setErase] = useState(false)
    const [drawing, setDrawing] = useState(false)
    useEffect(() => {
      const canvas = canvasRef.current
      const context = canvas?.getContext('2d')
      if (canvas && context) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height) }
    }, [])
    const position = (event: PointerEvent<HTMLCanvasElement>) => {
      const rect = event.currentTarget.getBoundingClientRect()
      return { x: (event.clientX - rect.left) * event.currentTarget.width / rect.width, y: (event.clientY - rect.top) * event.currentTarget.height / rect.height }
    }
    const down = (event: PointerEvent<HTMLCanvasElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId)
      const point = position(event), context = canvasRef.current?.getContext('2d')
      if (!context) return
      context.beginPath(); context.moveTo(point.x, point.y); context.strokeStyle = erase ? '#ffffff' : color; context.lineWidth = size; context.lineCap = 'round'; context.lineJoin = 'round'; setDrawing(true)
    }
    const move = (event: PointerEvent<HTMLCanvasElement>) => {
      if (!drawing) return
      const point = position(event), context = canvasRef.current?.getContext('2d')
      if (context) { context.lineTo(point.x, point.y); context.stroke() }
    }
    const clear = () => { const canvas = canvasRef.current, context = canvas?.getContext('2d'); if (canvas && context) { context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height) } }
    const download = () => {
      const link = document.createElement('a')
      link.download = `organisation-doodle-${todayKey()}.png`
      link.href = canvasRef.current?.toDataURL('image/png') ?? ''
      link.click()
    }
    return <div className="activity-content"><div className="activity-kicker"><Brush size={18}/> CREATIVE CORNER</div><h2>A little space to doodle</h2><p className="activity-lead">Draw with a mouse, stylus or your finger. Your sketch stays on this device.</p><div className="drawing-tools"><label><Palette size={15}/>Colour<input type="color" value={color} onChange={event => { setColor(event.target.value); setErase(false) }}/></label><label>Brush size<input type="range" min="2" max="24" value={size} onChange={event => setSize(Number(event.target.value))}/><small>{size}px</small></label><button className={erase ? 'secondary eraser-active' : 'secondary'} onClick={() => setErase(!erase)}><Eraser size={15}/>{erase ? 'Drawing' : 'Eraser'}</button><button className="secondary" onClick={clear}><RotateCcw size={15}/>Clear</button><button className="primary" onClick={download}><Download size={15}/>Download</button></div><canvas ref={canvasRef} width={1000} height={520} className="drawing-canvas" aria-label="Drawing canvas" onPointerDown={down} onPointerMove={move} onPointerUp={() => setDrawing(false)} onPointerCancel={() => setDrawing(false)}/></div>
  }

  type ChatMessage = { role: 'user' | 'assistant'; content: string }
  function FunAssistant() {
    const { activeOrganisation } = useOrganisation()
    const [messages, setMessages] = useState<ChatMessage[]>([])
    const [input, setInput] = useState('')
    const [sending, setSending] = useState(false)
    const [error, setError] = useState('')
    const send = async (value: string) => {
      const text = value.trim()
      if (!text || sending) return
      if (!supabase) { setError('The assistant connection is not configured.'); return }
      const next = [...messages, { role: 'user' as const, content: text }].slice(-20)
      if (next[0]?.role === 'assistant') next.shift()
      setMessages(next); setInput(''); setSending(true); setError('')
      try {
        const { data, error: invokeError } = await supabase.functions.invoke<{ reply: string; error?: string }>('application-assistant', { body: { organisation_id: activeOrganisation?.id, operation: 'chat', mode: 'fun', model: 'openrouter/free', messages: next } })
        if (invokeError) {
          let detail = invokeError.message
          if (invokeError.context instanceof Response) {
            try { const body: unknown = await invokeError.context.clone().json(); if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') detail = body.error } catch { /* Keep the original function error. */ }
          }
          throw new Error(detail)
        }
        if (!data || typeof data.reply !== 'string' || !data.reply.trim()) throw new Error(data?.error ?? 'The assistant returned an empty reply.')
        setMessages(current => [...current, { role: 'assistant', content: data.reply.trim() }])
      } catch (sendError) {
        setError(sendError instanceof Error ? sendError.message : 'Could not reach the assistant.')
        setMessages(current => current.slice(0, -1))
      } finally { setSending(false) }
    }
    const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void send(input) }
    return <div className="fun-ai-content"><div className="activity-kicker"><Bot size={18}/> {activeOrganisation?.name ?? 'Organisation'} AI · JUST FOR FUN</div><h2>What are you curious about?</h2><p className="activity-lead">Try a game, ask for a brain teaser or explore a learning topic.</p><div className="ai-prompt-chips">{['Challenge me with five difficult questions','Give me a mystery to solve','Teach me something interesting about robotics','Let’s play 20 Questions'].map(prompt => <button key={prompt} onClick={() => void send(prompt)} disabled={sending}>{prompt}</button>)}</div><div className="fun-ai-messages" aria-live="polite">{messages.length === 0 && <div className="fun-ai-welcome"><Bot size={23}/><p>Hi! I can host a guessing game, share a puzzle or explain a topic. For factual questions, I’ll flag uncertainty rather than invent a source.</p></div>}{messages.map((message, index) => <div key={index} className={`fun-ai-message ${message.role}`}>{message.content}</div>)}{sending && <div className="fun-ai-message assistant"><LoaderCircle size={16} className="spin"/> Thinking…</div>}</div>{error && <p className="fun-ai-error" role="alert">{error}</p>}<form className="fun-ai-form" onSubmit={submit}><input value={input} onChange={event => setInput(event.target.value)} placeholder="Ask for a game, puzzle or interesting fact…" aria-label="Your entertainment request"/><button className="primary" disabled={sending || !input.trim()}><Send size={15}/>Ask</button></form><small className="fun-ai-note">This entertainment chat does not access or modify your reports or activity records.</small></div>
  }
function TicTacToe({ profile, onRecord, onComplete }: { profile: Profile; onRecord: (tic: Profile['tic']) => void; onComplete: (points?: number) => void }) {
  const [mode, setMode] = useState<'two' | 'ai'>('ai')
  const [difficulty, setDifficulty] = useState('Medium')
  const [board, setBoard] = useState<Mark[]>(Array(9).fill(null))
  const [turn, setTurn] = useState<Mark>('X')
  const [paused, setPaused] = useState(false)
  const outcome = winningMark(board)
  const draw = !outcome && board.every(Boolean)
  const reset = () => { setBoard(Array(9).fill(null)); setTurn('X'); setPaused(false) }

  useEffect(() => {
    if (mode !== 'ai' || turn !== 'O' || outcome || draw || paused) return
    const timer = window.setTimeout(() => {
      const moves = board.map((value, index) => value === null ? index : -1).filter(index => index >= 0)
      let move = moves[Math.floor(Math.random() * moves.length)]
      if (difficulty !== 'Easy') {
        const win = moves.find(index => { const test = [...board]; test[index] = 'O'; return winningMark(test) === 'O' })
        const block = moves.find(index => { const test = [...board]; test[index] = 'X'; return winningMark(test) === 'X' })
        if (win !== undefined) move = win
        else if (block !== undefined) move = block
        else if (difficulty === 'Hard') move = moves.reduce((best, index) => {
          const test = [...board], bestTest = [...board]
          test[index] = 'O'; bestTest[best] = 'O'
          return minimax(test, 'X', 0) > minimax(bestTest, 'X', 0) ? index : best
        }, moves[0])
      }
      const next = [...board]; next[move] = 'O'; setBoard(next); setTurn('X')
    }, 350)
    return () => window.clearTimeout(timer)
  }, [mode, turn, outcome, draw, paused, board, difficulty])
  useEffect(() => {
    if (!outcome && !draw) return
    const next = { ...profile.tic, wins: profile.tic.wins + (outcome === 'X' ? 1 : 0), losses: profile.tic.losses + (outcome === 'O' ? 1 : 0), draws: profile.tic.draws + (draw ? 1 : 0) }
    onRecord(next)
    if (outcome === 'X') onComplete(10)
  // Record only when a game ends; changes to the parent's profile must not re-count this result.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outcome, draw])
  const play = (index: number) => {
    if (board[index] || outcome || draw || paused || (mode === 'ai' && turn === 'O')) return
    const next = [...board]; next[index] = turn; setBoard(next); setTurn(turn === 'X' ? 'O' : 'X')
  }
  return <div className="game-content"><GameHeading title="Tic-Tac-Toe" instructions="Play a friend or play X against the computer. Choose a square to make your move."><div className="game-selectors"><label>Mode<select value={mode} onChange={event => { setMode(event.target.value as 'two' | 'ai'); reset() }}><option value="ai">Vs computer</option><option value="two">Two players</option></select></label>{mode === 'ai' && <label>AI level<select value={difficulty} onChange={event => setDifficulty(event.target.value)}>{['Easy','Medium','Hard'].map(value => <option key={value}>{value}</option>)}</select></label>}</div></GameHeading><div className="tic-layout"><div><div className="tic-status">{outcome ? `${outcome === 'X' ? 'X wins!' : 'O wins!'}` : draw ? 'It’s a draw!' : `${turn}’s turn`}</div><div className="tic-board">{board.map((mark,index) => <button key={index} className={mark ? `mark-${mark.toLowerCase()}` : ''} onClick={() => play(index)}>{mark}</button>)}</div><div className="game-controls"><button className="secondary" onClick={reset}><RotateCcw size={15}/>Restart</button><button className="secondary" onClick={() => setPaused(!paused)}><Pause size={15}/>{paused ? 'Resume' : 'Pause'}</button></div></div><aside className="tic-score"><h3>Your record</h3><div><span>Wins</span><strong>{profile.tic.wins}</strong></div><div><span>Losses</span><strong>{profile.tic.losses}</strong></div><div><span>Draws</span><strong>{profile.tic.draws}</strong></div></aside></div></div>
}

export default FunZone
