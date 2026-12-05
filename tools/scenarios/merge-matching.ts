// Baseline: 40 clips with identical params merge losslessly, in order, with the right duration.
import { sameParamsMergeScenario } from './_merge-same-params.ts';

export default sameParamsMergeScenario('matching', 'Open matching/ (40 identical-param clips) as a batch, merge them, verify the output');
