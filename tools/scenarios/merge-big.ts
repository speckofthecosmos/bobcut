// Scale: 300 tiny identical-param clips merge losslessly, in order.
import { sameParamsMergeScenario } from './_merge-same-params.ts';

export default sameParamsMergeScenario('big', 'Open big/ (300 two-second clips) as a batch, merge them, verify the output');
