import Ajv2020 from 'ajv/dist/2020.js';
import { readFileSync } from 'node:fs';

const load = name => JSON.parse(readFileSync(new URL(`../schema/${name}`, import.meta.url), 'utf8'));

export const intentSchema = load('intent.schema.json');
export const verdictSchema = load('verdict.schema.json');

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
const validators = { intent: ajv.compile(intentSchema), verdict: ajv.compile(verdictSchema) };

export function schemaErrors(kind, value) {
  const validate = validators[kind];
  if (validate(value)) return [];
  return validate.errors
    .filter(error => error.keyword !== 'if')
    .map(error => {
      let message = error.message;
      if (error.keyword === 'additionalProperties') message = `unknown property ${error.params.additionalProperty}`;
      if (error.keyword === 'required') message = `missing required property ${error.params.missingProperty}`;
      if (error.keyword === 'enum') message = `${message}: ${error.params.allowedValues.join(', ')}`;
      return { pointer: error.instancePath || '/', message };
    });
}
