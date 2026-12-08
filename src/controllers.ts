import { createDialogController } from '@ui-sdk/react/dialog';
import { createDrawerController } from '@ui-sdk/react/drawer';
import { createTooltipController } from '@ui-sdk/react/tooltip';

// Triggers on the board and in the menu sit outside their dialogs, so they connect through controllers.
export const newCtl = createDialogController();
export const cmdCtl = createDialogController();
export const menuCtl = createDrawerController();
export const tipCtl = createTooltipController<string>();
