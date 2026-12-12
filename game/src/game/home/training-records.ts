import { TRAINING_SCENARIOS, type TrainingScenario } from "./escape-training-state";
export type TrainingResult = {seconds:number;accuracy:number;scenario?:TrainingScenario;score?:number};
export type TrainingBests = Partial<Record<TrainingScenario,{seconds:number;score:number}>>;
export function sanitizeTrainingBests(raw:unknown):TrainingBests{
  const out:TrainingBests={};
  if(!raw||typeof raw!=="object")return out;
  for(const id of Object.keys(TRAINING_SCENARIOS) as TrainingScenario[]){
    const value=(raw as Record<string,unknown>)[id];
    if(!value||typeof value!=="object")continue;
    const v=value as {seconds:unknown;score:unknown};
    if(typeof v.seconds==="number"&&Number.isFinite(v.seconds)&&v.seconds>=0&&v.seconds<=TRAINING_SCENARIOS[id].seconds&&
      typeof v.score==="number"&&Number.isInteger(v.score)&&v.score>=0&&v.score<=100)out[id]={seconds:v.seconds,score:v.score};
  }
  return out;
}
export function updateTrainingBest(raw:unknown,result:TrainingResult){
  const out=sanitizeTrainingBests(raw),id=result.scenario;
  if(!id||result.score===undefined)return out;
  const valid=sanitizeTrainingBests({[id]:{seconds:result.seconds,score:result.score}})[id];
  const previous=out[id];
  if(valid&&(!previous||valid.score>previous.score||valid.score===previous.score&&valid.seconds<previous.seconds))out[id]=valid;
  return out;
}
