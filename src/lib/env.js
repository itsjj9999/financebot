// Runs before anything else looks at process.env or opens a connection.
import net from 'node:net'
import { resolve } from 'node:path'
import process from 'node:process'

// Reads the .env file, if there is one. A value already set in the terminal wins.
try {
  process.loadEnvFile(resolve(import.meta.dirname, '..', '..', '.env'))
} catch {
  // No .env file is fine: every setting in it is optional.
}

// Node gives up on a connection after a quarter of a second, which is too short
// for a slow home network. Allow three seconds.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000)
