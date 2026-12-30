/**
 * The fields of science Insights uses (step 7a). Pure data.
 *
 * A field is a plain name and the parts of the National Library of
 * Medicine's subject tree (MeSH) that belong to it. The owner approves the
 * names and what each one holds. It is a list to compare people with
 * notices, and nothing in matching reads it.
 *
 * Each branch is its place in the tree and its heading there. The heading
 * is for a reader, and to notice a branch the yearly edition of the tree
 * has moved: `checkFields` compares the two. Everything beneath a branch
 * belongs to it, unless a longer branch says otherwise, so "Autoimmune
 * Diseases" can hold everything but type 1 diabetes.
 *
 * Branches are from the edition in `mesh_descriptors`, which is older than
 * 2027's. The 2027 edition moves dementia, among others, so run
 * `npm run insights:fields` after loading it and mend what it reports.
 *
 * Adding, renaming or splitting a field changes what looks thin and what
 * looks full. Change it only on the owner's word.
 */
export type FieldKey = (typeof FIELDS)[number]["key"];

export type Field = {
  key: string;
  name: string;
  /** Laboratory and data work that serves every field. It places a theme only when no other field does. */
  general?: true;
  branches: ReadonlyArray<readonly [tree: string, heading: string]>;
};

export const FIELDS = [
  {
    key: "immune_cells",
    name: "Immune cells and signals",
    branches: [
      ["A11.118.637", "Leukocytes"],
      ["A11.063", "Antibody-Producing Cells"],
      ["A11.066", "Antigen-Presenting Cells"],
      ["A11.627", "Myeloid Cells"],
      ["A11.733", "Phagocytes"],
      ["A11.900", "Thymocytes"],
      ["A15.382", "Immune System"],
      ["A10.549", "Lymphoid Tissue"],
      ["G12", "Immune System Phenomena"],
      ["D23.529.374", "Cytokines"],
      ["D23.050", "Antigens"],
      ["D12.776.465.782", "CTLA-4 Antigen"],
      ["D12.776.465.844", "Programmed Cell Death 1 Receptor"],
      ["D12.776.124.486", "Immunoproteins"],
      ["D12.776.543.750.705.816.824", "Receptors, Antigen, T-Cell"],
      ["C23.550.470", "Inflammation"],
      ["C20.673", "Immunologic Deficiency Syndromes"],
      ["H02.403.044", "Allergy and Immunology"],
    ],
  },
  {
    key: "autoimmunity",
    name: "Autoimmunity and tolerance",
    branches: [
      ["C20.111", "Autoimmune Diseases"],
      ["G12.450.192", "Autoimmunity"],
      ["G12.535.425", "Immune Tolerance"],
      ["D23.050.422", "Autoantigens"],
      ["D12.776.124.486.485.114.323", "Autoantibodies"],
      ["D12.776.930.123", "AIRE Protein"],
      ["A11.118.637.555.567.569.500.700", "T-Lymphocytes, Regulatory"],
    ],
  },
  {
    key: "infection",
    name: "Infection and host defense",
    branches: [
      ["C01", "Infections"],
      ["C01.150", "Bacterial Infections and Mycoses"],
      ["C01.610", "Parasitic Diseases"],
      ["C01.925", "Virus Diseases"],
      ["C20.673.480", "HIV Infections"],
      ["B03", "Bacteria"],
      ["B04", "Viruses"],
      ["B01.300", "Fungi"],
      ["D20.215.894", "Vaccines"],
      ["D27.505.954.122", "Anti-Infective Agents"],
      ["H02.403.894", "Vaccinology"],
      ["N06.850.290", "Disease Outbreaks"],
    ],
  },
  {
    key: "allergy",
    name: "Allergy and asthma",
    branches: [
      ["C20.543", "Hypersensitivity"],
      ["C08.127.108", "Asthma"],
      ["C08.674", "Respiratory Hypersensitivity"],
      ["D23.050.063", "Allergens"],
    ],
  },
  {
    key: "transplantation",
    name: "Transplantation",
    branches: [
      ["E04.936", "Transplantation"],
      ["E04.936.450", "Organ Transplantation"],
      ["E04.936.580", "Tissue Transplantation"],
      ["E02.095.147.725", "Tissue Transplantation"],
      ["G12.875", "Transplantation Immunology"],
      ["C20.452", "Graft vs Host Disease"],
      ["M01.898", "Tissue Donors"],
    ],
  },
  {
    key: "cancer",
    name: "Cancer and tumor immunity",
    branches: [
      ["C04", "Neoplasms"],
      ["C06.301", "Digestive System Neoplasms"],
      ["C08.785", "Respiratory Tract Neoplasms"],
      ["C10.551", "Nervous System Neoplasms"],
      ["C12.900", "Urogenital Neoplasms"],
      ["C19.344", "Endocrine Gland Neoplasms"],
      ["A11.872.650", "Neoplastic Stem Cells"],
      ["G04.366.500", "Tumor Microenvironment"],
      ["G12.485", "Immunoediting, Cancer"],
      ["G12.900", "Tumor Escape"],
      ["D23.101.140", "Biomarkers, Tumor"],
      ["D12.776.624", "Neoplasm Proteins"],
      ["D27.505.954.248", "Antineoplastic Agents"],
      ["D27.505.519.507", "Immune Checkpoint Inhibitors"],
      ["H02.403.429.515", "Medical Oncology"],
    ],
  },
  {
    key: "cell_gene_therapy",
    name: "Cell and gene therapy",
    branches: [
      ["E02.095.147", "Cell- and Tissue-Based Therapy"],
      ["E02.095.301", "Genetic Therapy"],
      ["E02.095.465.425.400.330.050.400", "Immunotherapy, Adoptive"],
      ["E05.393.420", "Genetic Engineering"],
      ["D12.776.543.750.655.500", "Receptors, Chimeric Antigen"],
      ["A11.872.700", "Pluripotent Stem Cells"],
      ["H02.403.750", "Regenerative Medicine"],
    ],
  },
  {
    key: "type1_islets",
    name: "Type 1 diabetes and islets",
    branches: [
      ["C18.452.394.750.124", "Diabetes Mellitus, Type 1"],
      ["C19.246.267", "Diabetes Mellitus, Type 1"],
      ["C20.111.327", "Diabetes Mellitus, Type 1"],
      ["C19.246.240", "Diabetes Mellitus, Experimental"],
      ["C19.246.656", "Latent Autoimmune Diabetes in Adults"],
      ["A03.734.414", "Islets of Langerhans"],
      ["A06.300.414", "Islets of Langerhans"],
      ["A03.734", "Pancreas"],
      ["E04.210.752", "Pancreatectomy"],
      ["G07.475", "Insulin Secretion"],
      ["G03.442", "Insulin Secretion"],
      ["D06.472.699.587.200.500.250", "C-Peptide"],
      ["E02.095.147.500.250", "Islets of Langerhans Transplantation"],
      ["E04.936.225.375", "Islets of Langerhans Transplantation"],
      ["E04.270.550", "Islets of Langerhans Transplantation"],
    ],
  },
  {
    key: "type2_metabolism",
    name: "Type 2 diabetes and metabolism",
    branches: [
      ["C18.452", "Metabolic Diseases"],
      ["C19.246", "Diabetes Mellitus"],
      ["D06.472.699.587", "Pancreatic Hormones"],
      ["D09.947.875.359.448", "Glucose"],
      ["D12.776.124.400.354", "Glycated Hemoglobin"],
      ["D27.505.696.422", "Hypoglycemic Agents"],
      ["E01.370.374.100", "Blood Glucose Self-Monitoring"],
      ["G03.191", "Carbohydrate Metabolism"],
      ["G03.295", "Energy Metabolism"],
      ["G03.458", "Lipid Metabolism"],
      ["D06.472.317.680.500.500", "Glucagon-Like Peptide 1"],
    ],
  },
  {
    key: "obesity_nutrition",
    name: "Obesity and nutrition",
    branches: [
      ["C18.654", "Nutrition Disorders"],
      ["C23.888.144.699", "Overweight"],
      ["A10.165.114", "Adipose Tissue"],
      ["A11.329.114", "Adipocytes"],
      ["D23.529.024", "Adipokines"],
      ["D23.529.074", "Agouti-Related Protein"],
      ["G03.180", "Body Composition"],
      ["E02.642", "Nutrition Therapy"],
      ["E02.650", "Obesity Management"],
      ["E04.062", "Bariatric Surgery"],
      ["F01.145.407", "Feeding Behavior"],
      ["G07.203", "Diet, Food, and Nutrition"],
    ],
  },
  {
    key: "heart_kidney",
    name: "Heart, vessels and kidney",
    branches: [
      ["C14", "Cardiovascular Diseases"],
      ["A07", "Cardiovascular System"],
      ["G09.330", "Cardiovascular Physiological Phenomena"],
      ["A05.810.453", "Kidney"],
      ["A11.436.275", "Endothelial Cells"],
      ["C12.050.351.968.419", "Kidney Diseases"],
      ["C12.200.777.419", "Kidney Diseases"],
      ["C12.950.419", "Kidney Diseases"],
      ["E02.870.300", "Renal Dialysis"],
      ["E01.370.370", "Diagnostic Techniques, Cardiovascular"],
    ],
  },
  {
    key: "brain",
    name: "Brain and nervous system",
    branches: [
      ["C10", "Nervous System Diseases"],
      ["A08", "Nervous System"],
      ["A11.650", "Neuroglia"],
      ["A11.671", "Neurons"],
      ["A11.872.653", "Neural Stem Cells"],
      ["G11.561", "Nervous System Physiological Phenomena"],
      ["E05.629", "Neuroimaging"],
      ["H01.158.610", "Neurosciences"],
      ["H02.403.600", "Neurology"],
    ],
  },
  {
    key: "aging",
    name: "Aging and dementia",
    branches: [
      ["G07.345.124", "Aging"],
      ["C10.228.140.380", "Dementia"],
      ["F03.615", "Neurocognitive Disorders"],
      ["C10.574.945", "Tauopathies"],
      ["C23.550.359", "Frailty"],
      ["G04.043", "Cellular Senescence"],
      ["E05.318.308.225", "Geriatric Assessment"],
      ["H02.403.355", "Geriatrics"],
      ["J03.775.462", "Homes for the Aged"],
      ["N02.278.825", "Residential Facilities"],
      ["N02.421.320", "Health Services for the Aged"],
      ["N05.715.360.300.360", "Geriatric Assessment"],
    ],
  },
  {
    key: "gut_liver",
    name: "Gut, liver and microbiome",
    branches: [
      ["C06", "Digestive System Diseases"],
      ["A03.556", "Gastrointestinal Tract"],
      ["A03.620", "Liver"],
      ["G06.591", "Microbiota"],
      ["G10.261", "Digestive System Physiological Phenomena"],
      ["E02.095.231", "Fecal Microbiota Transplantation"],
    ],
  },
  {
    key: "bone_joint",
    name: "Bone, joint and muscle",
    branches: [
      ["C05", "Musculoskeletal Diseases"],
      ["A02", "Musculoskeletal System"],
      ["A10.690", "Muscles"],
      ["A11.329.171", "Chondrocytes"],
      ["A11.329.372.700", "Osteoclasts"],
      ["A11.329.629", "Osteoblasts"],
      ["A11.620", "Muscle Cells"],
      ["G11.427", "Musculoskeletal Physiological Phenomena"],
    ],
  },
  {
    key: "pregnancy_child",
    name: "Pregnancy and child health",
    branches: [
      ["C12.050.703", "Pregnancy Complications"],
      ["C16.300", "Fetal Diseases"],
      ["C16.614", "Infant, Newborn, Diseases"],
      ["C19.246.200", "Diabetes, Gestational"],
      ["A16", "Embryonic Structures"],
      ["G08.686", "Reproductive Physiological Phenomena"],
      ["F01.525", "Human Development"],
      ["G07.345.374.750", "Child Development"],
      ["H02.403.670", "Pediatrics"],
      ["N01.400.225", "Child Health"],
      ["N01.400.900.500", "Maternal Health"],
      ["N02.421.585.786", "Prenatal Care"],
    ],
  },
  {
    key: "genes_cells",
    name: "Genes, cells and development",
    general: true,
    branches: [
      ["A11", "Cells"],
      ["G04", "Cell Physiological Phenomena"],
      ["G05", "Genetic Phenomena"],
      ["G07.345", "Growth and Development"],
      ["D12.776", "Proteins"],
      ["D08.811", "Enzymes"],
      ["D13", "Nucleic Acids, Nucleotides, and Nucleosides"],
      ["E05.393", "Genetic Techniques"],
      ["C16", "Congenital, Hereditary, and Neonatal Diseases and Abnormalities"],
      ["B01.050.500.500.294.400.875.660.250.250", "Caenorhabditis elegans"],
      ["B01.050.500.131.617.720.500.500.750.310.250.500", "Drosophila melanogaster"],
      ["B01.050.150.900.493.200.244.828", "Zebrafish"],
    ],
  },
  {
    key: "data_imaging",
    name: "Data science and imaging",
    general: true,
    branches: [
      ["L01.224", "Computing Methodologies"],
      ["L01.313", "Informatics"],
      ["G17.035", "Algorithms"],
      ["H01.158.273.180", "Computational Biology"],
      ["E01.370.350", "Diagnostic Imaging"],
    ],
  },
  {
    key: "population_health",
    name: "Population health and health systems",
    branches: [
      ["N01", "Population Characteristics"],
      ["N02", "Health Care Facilities Workforce and Services"],
      ["N03", "Health Care Economics and Organizations"],
      ["N04", "Health Services Administration"],
      ["N05", "Health Care Quality, Access, and Evaluation"],
      ["N06.850", "Public Health"],
      ["I01", "Social Sciences"],
      ["M01.085", "Caregivers"],
      ["E02.760", "Patient Care"],
      ["F01.145.488", "Health Behavior"],
      ["F01.145.805", "Smoking"],
      ["F01.145.958", "Tobacco Use"],
      ["H02.403.371", "Global Health"],
      ["H02.403.720", "Public Health"],
    ],
  },
] as const satisfies readonly Field[];
