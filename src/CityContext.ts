import { createContext } from 'react'
import type { city } from './city'
export const CityContext = createContext<ReturnType<typeof city>>(new Map())
