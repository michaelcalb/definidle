import clientPromise from './mongo'
import type { WordOfTheDay, WordMeaning } from '@/models/word'

const RANDOM_WORD_API = 'https://api.api-ninjas.com/v2/randomword'
const DICTIONARY_API = 'https://api.dictionaryapi.dev/api/v2/entries/en/'
const MAX_ATTEMPTS = 10

interface DictionaryEntry {
	word: string
	meanings: Array<{
		partOfSpeech: string
		definitions: Array<{
			definition: string
			synonyms?: string[]
			antonyms?: string[]
			example?: string
		}>
	}>
}

export async function fetchAndStoreWord(): Promise<WordOfTheDay> {
	const apiKey = process.env.API_NINJAS_API_KEY
	if (!apiKey) {
		throw new Error('API_NINJAS_API_KEY environment variable is not defined')
	}

	const client = await clientPromise
	const db = client.db('definidle')
	const collection = db.collection<WordOfTheDay>('dailyWords')

	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		const response = await fetch(RANDOM_WORD_API, {
			headers: { 'X-Api-Key': apiKey },
			cache: 'no-store',
		})

		if (!response.ok) {
			throw new Error(`Random word API failed with status ${response.status}`)
		}

		const [word] = await response.json()
		if (!word || typeof word !== 'string') {
			throw new Error('Random word API returned an invalid response')
		}

		const dictResponse = await fetch(
			DICTIONARY_API + encodeURIComponent(word),
			{ cache: 'no-store' }
		)

		if (!dictResponse.ok) {
			console.log('Skipping word without dictionary entry:', {
				word,
				attempt,
			})
			continue
		}

		const [entry]: DictionaryEntry[] = await dictResponse.json()
		if (!entry?.meanings?.length) {
			continue
		}

		const meanings: WordMeaning[] = entry.meanings
			.filter((m) => m.definitions && m.definitions.length > 0)
			.map((m) => ({
				partOfSpeech: m.partOfSpeech || 'unknown',
				definitions: m.definitions.map((d) => ({
					definition: d.definition || '',
					synonyms: d.synonyms || [],
					antonyms: d.antonyms || [],
					examples: d.example ? [d.example] : [],
				})),
			}))

		if (meanings.length === 0) {
			continue
		}

		const wordDoc: WordOfTheDay = {
			_id: 'current',
			word: entry.word,
			meanings,
		}

		await collection.updateOne(
			{ _id: 'current' },
			{ $set: wordDoc },
			{ upsert: true }
		)

		return wordDoc
	}

	throw new Error(`Failed to fetch a usable word after ${MAX_ATTEMPTS} attempts`)
}
