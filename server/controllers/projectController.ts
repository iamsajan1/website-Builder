import{ Request, Response} from 'express'

import prisma from "../lib/prisma.js";
import openai from "../configs/openai.js";
//revision

export const makeRevision = async (req: Request, res: Response) => {
    const userId = req.userId;
  try {
    const {projectId}=req.params;
    const {message}=req.body;
    const user= await prisma.user.findUnique({
        where:{id:userId}
    })
    if(!user || !userId){

          return res.status(401).json({ message: "unauthorised" });
    }
    if(user.credits <5){
        return res.status(403).json({message:'add more credits to make changes'})

    }
    if(!message || message.trim() === ''){
                return res.status(400).json({message:'please enter a valid prompt'})

    }
    const currentProject= await prisma.websiteProject.findUnique({
        where:{id:projectId, userId},
        include:{versions:true}
    })
    if(!currentProject){
        return res.status(400).json({message:'project not found'})
    }
    await prisma.conversation.create({
        data:{
            role:'user',
            content:message,
            projectId
        }
    })
    await prisma.user.update({
        where:{id:userId},
        data:{credits:{decrement:5}}
    })
    //enhance user prompt
    const prompEnhancedResponse =await openai.chat.completions.create({
        model: "openai/gpt-4o-mini",
        messages:[
            {
                role:'system',
                content:`You are a prompt enhancement specialist. The user wants to make changes to their website. Enhance their request to be more specific and actionable for a web developer.

    Enhance this by:
    1. Being specific about what elements to change
    2. Mentioning design details (colors, spacing, sizes)
    3. Clarifying the desired outcome
    4. Using clear technical terms

Return ONLY the enhanced request, nothing else. Keep it concise (1-2 sentences). `
            },
            {
                role:'user',
                content:`User's Request :"${message}"`
            }
        ]
    })
    const enhancedPrompt= prompEnhancedResponse.choices[0].message.content;
    await prisma.conversation.create({
        data:{
            role:'assistant',
            content:`I have enhanced your prompt to :"${enhancedPrompt}"`,
            projectId
        }
    })
    await prisma.conversation.create({
        data:{
            role:'assistant',
            content:"now making changes to your website",
            projectId
        }
    })
    // code
    const codeGenerationResponse= await openai.chat.completions.create({
        model:'z-ai/glm-4.5-air:free',
        messages:[
            {
                role:'system',
                content:`You are an expert web developer. 

    CRITICAL REQUIREMENTS:
    - Return ONLY the complete updated HTML code with the requested changes.
    - Use Tailwind CSS for ALL styling (NO custom CSS).
    - Use Tailwind utility classes for all styling changes.
    - Include all JavaScript in <script> tags before closing </body>
    - Make sure it's a complete, standalone HTML document with Tailwind CSS
    - Return the HTML Code Only, nothing else

    Apply the requested changes while maintaining the Tailwind CSS styling approach.`
            },
            {
                 role:'user',
                content:`here is the current websiteCode :"${currentProject.current_code}" The user wants thus change:"${enhancedPrompt}"`
            }
        ]
    })
    const code=codeGenerationResponse.choices[0].message.content || '';
    if(!code){
        await prisma.conversation.create({
            data:{
                role:'assistant',
            content:'Unable to generate the code , please try again ',
            projectId
            }
        })
        await prisma.user.update({
        where:{id:userId},
        data:{credits:{increment:5}}
    })
    return;
    }
    const version= await prisma.version.create({
        data:{
            code:code.replace(/```[a-z]*\n?/gi,'').replace(/```$/g,'')
            .trim(),
            description:'changes made ',
            projectId
        }
    })
    await prisma.conversation.create({
        data:{
            role:'assistant',
            content:'i have made the changes in your website now you can preview it',
            projectId
        }
    })
    await prisma.websiteProject.update({
        where:{id:projectId},
        data:{
            current_code:code.replace(/```[a-z]*\n?/gi,'').replace(/```$/g,'')
            .trim(),
            current_version_index:version.id
        }
    })
    res.json({ message:'changes make successfully'});
  } catch (error:any) {
      await prisma.user.update({
        where:{id:userId},
        data:{credits:{increment:5}}
    })
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};

//rollback to specific version
export const rollBackToVersion = async (req: Request, res: Response) => {
  try {
    const userId= req.userId;
    if(! userId){
       return res.status(401).json({message:'unauthorized user'})

    }
    const{projectId, versionId}=req.params;
    const project= await prisma.websiteProject.findUnique({
        where:{id:projectId, userId},
        include:{versions:true}
    })
    if(!project){
        return res.status(404).json({message:'project not found'})

    }
    const version= project?.versions.find((version)=>version.id ===versionId)
    if(!version){
        return res.status(404).json({message:'verison not found'})
    }
    await prisma.websiteProject.update({
        where:{id:projectId},
        data:{
            current_code:version.code,
            current_version_index:version.id
        }
    })
    await prisma.conversation.create({
        data:{
            role:'assistant',
            content:'i have rolled back your website to selected version. you can preview it',
            projectId
        }
    })
    res.json({message:'version rolled back'})
  } catch (error:any) {
console.log(error.code || error.message);
    res.status(500).json({ message: error.message });    
  }
};

//delete project

export const deleteProject = async (req: Request, res: Response) => {
  try {
    const userId= req.userId;
    const{projectId}=req.params;

  
    const project= await prisma.websiteProject.delete({
        where:{id:projectId, userId},
        include:{versions:true}
    })
    
    res.json({message:'Project deleted successfully'})
  } catch (error:any) {
console.log(error.code || error.message);
    res.status(500).json({ message: error.message });    
  }
};

//getting code for preview 
export const getProjectPreview = async (req: Request, res: Response) => {
  try {
    const userId= req.userId;
    const{projectId}=req.params;
 if(!userId){
           return res.status(401).json({message:'unauthorized user'})
 }
  
    const project= await prisma.websiteProject.findFirst({
        where:{id:projectId, userId},
        include:{versions:true}
    })
      if(!project){
        return res.status(404).json({message:'project not found'})

    }
    
    res.json({project})
  } catch (error:any) {
console.log(error.code || error.message);
    res.status(500).json({ message: error.message });    
  }
};

//get published project
export const getPublishedProject = async (req: Request, res: Response) => {
  try {
  
    const projects= await prisma.websiteProject.findMany({
        where:{isPublished:true},
        include:{user:true}
    })
    res.json({projects})
  } catch (error:any) {
console.log(error.code || error.message);
    res.status(500).json({ message: error.message });    
  }
};


//get single project by id
export const getProjectById = async (req: Request, res: Response) => {
  try {
    const{projectId}=req.params;
    const project= await prisma.websiteProject.findFirst({
        where:{id:projectId},
    })
     if(!project || project.isPublished === false || !project?.current_code){
        return res.status(404).json({message:'project not found'})

    }
    res.json({code:project.current_code})
  } catch (error:any) {
console.log(error.code || error.message);
    res.status(500).json({ message: error.message });    
  }
};

//save Project after change

export const saveProjectCode = async (req: Request, res: Response) => {
  try {
    const userId= req.userId;
    const{projectId}=req.params;
    const {code}=req.body;
if(! userId){
       return res.status(401).json({message:'unauthorized user'})

    }
    if(! code){
       return res.status(400).json({message:'code is required'})

    }


    const project= await prisma.websiteProject.findUnique({
        where:{id:projectId, userId},
    })
     if(!project){
        return res.status(404).json({message:'project not found'})


    }
    await prisma.websiteProject.update({
        where:{id:projectId},
        data:{
            current_code:code, current_version_index:''
        }
    })
    res.json({message:'project saved successfully'})
  } catch (error:any) {
console.log(error.code || error.message);
    res.status(500).json({ message: error.message });    
  }
};
