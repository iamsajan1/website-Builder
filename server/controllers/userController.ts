import { Request, Response } from "express";
import prisma from "../lib/prisma.js";
import openai from "../configs/openai.js";
import  Stripe from 'stripe'

// get user credit
export const getUserCredits = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: "unauthorised" });
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    res.json({ credits: user?.credits });
  } catch (error:any) {
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};


//create new project

export const createUserProject = async (req: Request, res: Response) => {
  const userId = req.userId;

  if (!userId) {
    return res.status(401).json({ message: "unauthorised" });
  }

  try {
    const { initial_prompt } = req.body;

    if (!initial_prompt?.trim()) {
      return res.status(400).json({ message: "Prompt is required" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.credits < 5) {
      return res
        .status(403)
        .json({ message: "Add credits to create more projects" });
    }

    // 1️⃣ Create project
    const project = await prisma.websiteProject.create({
      data: {
        name:
          initial_prompt.length > 50
            ? initial_prompt.substring(0, 47) + "..."
            : initial_prompt,
        initial_prompt,
        userId,
      },
    });

    // 2️⃣ Respond immediately (IMPORTANT)
    res.status(201).json({
      projectId: project.id,
    });

    // ============================
    // 🔥 BACKGROUND AI GENERATION
    // ============================

    try {
      // conversation: user
      await prisma.conversation.create({
        data: {
          role: "user",
          content: initial_prompt,
          projectId: project.id,
        },
      });

      // 🔹 Prompt enhancement
      const enhanceRes = await openai.chat.completions.create({
        model: "openai/gpt-4o-mini",
        messages: [
          {
            role: "system",
            content:
              "Enhance the user's website prompt with design, layout, sections, UX, responsiveness. Return only the enhanced prompt.",
          },
          {
            role: "user",
            content: initial_prompt,
          },
        ],
      });

      const enhancedPrompt =
        enhanceRes.choices[0].message.content || initial_prompt;

      // conversation: assistant
      await prisma.conversation.create({
        data: {
          role: "assistant",
          content: `Enhanced prompt: ${enhancedPrompt}`,
          projectId: project.id,
        },
      });

      // 🔹 Code generation
      const codeRes = await openai.chat.completions.create({
        model: "openai/gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: `Create a complete single-page website in pure HTML using Tailwind CSS CDN. Output ONLY HTML.`,
          },
          {
            role: "user",
            content: enhancedPrompt,
          },
        ],
      });

      const rawCode = codeRes.choices[0].message.content || "";
      const cleanCode = rawCode
        .replace(/```[a-z]*\n?/gi, "")
        .replace(/```/g, "")
        .trim();

      // version create
      const version = await prisma.version.create({
        data: {
          code: cleanCode,
          description: "Initial version",
          projectId: project.id,
        },
      });

      // update project
      await prisma.websiteProject.update({
        where: { id: project.id },
        data: {
          current_code: cleanCode,
          current_version_index: version.id,
        },
      });

      // decrement credits ONLY on success
      await prisma.user.update({
        where: { id: userId },
        data: {
          credits: { decrement: 5 },
          totalCreation: { increment: 1 },
        },
      });

      await prisma.conversation.create({
        data: {
          role: "assistant",
          content: "Your website is ready 🎉",
          projectId: project.id,
        },
      });
    } catch (bgError: any) {
      console.error("AI generation failed:", bgError.message);
    }
  } catch (error: any) {
    console.error(error.message);
  }
};


// get single user project 

export const getUserProject = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: "unauthorised" });
    }
    const {projectId}= req.params;
    const project =await prisma .websiteProject.findUnique
    ({
      where:{id:projectId, userId},
include: {
        conversation: {
          orderBy: { timestamp: "asc" },
        },
        versions: {
          orderBy: { timestamp: "asc" },
        },
      }, })
    res.json({ project });
  } catch (error:any) {
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};


// get all user project 
export const getUserProjects = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: "unauthorised" });
    }

    const projects =await prisma .websiteProject.findMany
    ({
      where:{userId},
      orderBy:{updatedAt:'desc'}
 })
    res.json({ projects });
  } catch (error:any) {
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};

//toggle project public

export const togglePublish = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: "unauthorised" });
    }
    const {projectId}= req.params;
const project=await prisma.websiteProject.findUnique({
  where:{id:projectId, userId}
})
if(!project){
  return res.status(401).json({message:'project noot found'});

}
await prisma.websiteProject.update({
  where:{id:projectId, userId},
  data:{isPublished: !project.isPublished}
})


   
    res.json({ message :project.isPublished? "project unpublished":'Project published successfully' });
  } catch (error:any) {
    console.log(error.code || error.message);
    res.status(500).json({ message: error.message });
  }
};

//purchse credit 


export const purchaseCredits = async (req: Request, res: Response) => {
  try {
    interface Plan{
      credits:number;
      amount:number;
    }
    const plans={
      basic:{credits:100, amount:5},
      pro:{credits:400, amount:19},
      enterprise:{credits:1000, amount:49},
    }
    const userId=req.userId;
   const {planId}=req.body as {planId: keyof typeof plans}
   const origin= req.headers.origin as string
   const plan:Plan=plans[planId]
   if(!plan){
    return res.status(404).json({message:'Plan not found'})
   }
   const transaction= await prisma.transaction.create({
    data:{
      userId:userId!,
      planId:req.body.planId,
      amount:plan.amount,
      credits:plan.credits
      
    }
   })
   const stripe= new Stripe(process.env.STRIPE_SECRET_KEY as string)
   const session = await stripe.checkout.sessions.create({
  success_url: `${origin}/loading`,
  cancel_url: `${origin}`,
  line_items: [
    {
      price_data:{
        currency:'usd',
        product_data:{
          name:`AiSiteBuilder - ${plan.credits} credits`
        },
        unit_amount:Math.floor(transaction.amount)*100
      },
      quantity:1
    },
  ],
  mode: 'payment',
  metadata:{
    transaction:transaction.id,
    appId:'ai-site-builder'
  },
  expires_at:Math.floor(Date.now()/1000)+30*60 //30 min
});
res.json({payment_link: session.url})
  } catch (error:any) {
    console.log(error.code || error.message);
    res.status(500).json({message:error.message});
  }

};