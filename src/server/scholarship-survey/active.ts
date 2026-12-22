import { isSurveyActive } from '~/server/surveys/settings'

export const SCHOLARSHIP_SURVEY_SCHOOL_YEAR = '2026-2027'

export const isScholarshipSurveyActive = (): Promise<boolean> => isSurveyActive('scholarship')
