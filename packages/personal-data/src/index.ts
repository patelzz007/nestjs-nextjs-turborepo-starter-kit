// Personal-data export and erasure (GDPR-style "download my data" and "erase my account"): the registries every module
// registers its exporter, eraser and erasure blockers into, and the helpers that turn database rows into export JSON.
// Who the subject is, how its access is enforced and what each module erases stay in the product.
export { PersonalDataErasureRegistry, type ErasureBlocker, type ErasureRegistryOptions, type PersonalDataEraser } from "./erasure-registry";
export { epochOrNullJson, rowsToJson } from "./export-json";
export { PersonalDataExportRegistry, type PersonalDataExporter, type PersonalDataSectionContent } from "./export-registry";
